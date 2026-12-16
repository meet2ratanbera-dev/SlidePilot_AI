import { randomBytes, randomInt } from 'node:crypto';

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const ALLOWED_COMMANDS = new Set([
  'SLIDEPILOT_NAV',
  'SLIDEPILOT_GOTO',
  'SLIDEPILOT_PAUSE',
  'SLIDEPILOT_ZOOM',
  'SLIDEPILOT_ZOOM_RESET',
  'SLIDEPILOT_LASER',
  'SLIDEPILOT_SPOTLIGHT',
  'SLIDEPILOT_VOICE_TEXT',
]);

function validateRemoteCommandPayload(command) {
  if (!command || typeof command !== 'object' || !ALLOWED_COMMANDS.has(command.type)) {
    return { ok: false, error: 'Unsupported remote command.' };
  }
  if (command.type === 'SLIDEPILOT_NAV') {
    const delta = Number(command.delta);
    if (!Number.isInteger(delta) || Math.abs(delta) > 50 || delta === 0) {
      return { ok: false, error: 'Invalid navigation delta.' };
    }
  }
  if (command.type === 'SLIDEPILOT_GOTO') {
    if (command.page !== 'last' && (!Number.isInteger(Number(command.page)) || Number(command.page) < 1)) {
      return { ok: false, error: 'Invalid target slide number.' };
    }
  }
  if (command.type === 'SLIDEPILOT_LASER' || command.type === 'SLIDEPILOT_SPOTLIGHT') {
    const x = Number(command.x ?? 0.5);
    const y = Number(command.y ?? 0.5);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
      return { ok: false, error: 'Pointer coordinates must be normalized between 0 and 1.' };
    }
  }
  if (command.type === 'SLIDEPILOT_ZOOM') {
    const value = Number(command.value);
    if (!Number.isFinite(value) || value < 0.25 || value > 3) {
      return { ok: false, error: 'Invalid zoom factor.' };
    }
  }
  return { ok: true };
}

export function createRemoteSessionService() {
  const sessions = new Map();
  const pairingIndex = new Map();

  function cleanupExpired() {
    const now = Date.now();
    for (const [id, session] of sessions.entries()) {
      if (session.expiresAt <= now) {
        pairingIndex.delete(session.pairingCode);
        for (const res of session.hostListeners) {
          try { res.end(); } catch {}
        }
        sessions.delete(id);
      }
    }
  }

  function createSession(initialState = {}, { hostUserId = null } = {}) {
    cleanupExpired();
    const sessionId = randomBytes(12).toString('hex');
    const hostToken = randomBytes(24).toString('hex');
    const pairingCode = String(randomInt(100000, 999999));

    const session = {
      sessionId,
      hostUserId: hostUserId || null,
      hostToken,
      pairingCode,
      remoteTokens: new Set(),
      hostListeners: new Set(),
      state: {
        current: Number(initialState.current) || 1,
        total: Number(initialState.total) || 1,
        title: String(initialState.title || 'Presentation').slice(0, 140),
        paused: Boolean(initialState.paused),
        totalElapsedSec: Number(initialState.totalElapsedSec) || 0,
      },
      expiresAt: Date.now() + SESSION_TTL_MS,
    };

    sessions.set(sessionId, session);
    pairingIndex.set(pairingCode, sessionId);
    return {
      sessionId,
      pairingCode,
      hostToken,
      expiresAt: session.expiresAt,
    };
  }

  function pairWithCode(pairingCode) {
    cleanupExpired();
    const sessionId = pairingIndex.get(String(pairingCode || '').trim());
    if (!sessionId) return null;
    const session = sessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) return null;

    const remoteToken = randomBytes(24).toString('hex');
    session.remoteTokens.add(remoteToken);
    return {
      sessionId: session.sessionId,
      remoteToken,
      state: session.state,
      expiresAt: session.expiresAt,
    };
  }

  function verifyHost(sessionId, token, userId = null) {
    cleanupExpired();
    const session = sessions.get(sessionId);
    if (!session || !token || session.hostToken !== token) return null;
    if (session.hostUserId && userId && session.hostUserId !== userId) return null;
    return session;
  }

  function verifyRemote(sessionId, token) {
    cleanupExpired();
    const session = sessions.get(sessionId);
    if (!session || !token || !session.remoteTokens.has(token)) return null;
    return session;
  }

  function updateHostState(sessionId, hostToken, statePatch, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    session.state = {
      ...session.state,
      ...(statePatch.current !== undefined ? { current: Number(statePatch.current) || 1 } : {}),
      ...(statePatch.total !== undefined ? { total: Number(statePatch.total) || 1 } : {}),
      ...(statePatch.title !== undefined ? { title: String(statePatch.title || 'Presentation').slice(0, 140) } : {}),
      ...(statePatch.paused !== undefined ? { paused: Boolean(statePatch.paused) } : {}),
      ...(statePatch.totalElapsedSec !== undefined ? { totalElapsedSec: Number(statePatch.totalElapsedSec) || 0 } : {}),
    };
    return session.state;
  }

  function getSessionState(sessionId, token) {
    const session = verifyRemote(sessionId, token) || verifyHost(sessionId, token);
    return session ? session.state : null;
  }

  function registerHostListener(sessionId, hostToken, res, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return false;
    session.hostListeners.add(res);
    res.on('close', () => {
      session.hostListeners.delete(res);
    });
    return true;
  }

  function dispatchRemoteCommand(sessionId, remoteToken, command) {
    const session = verifyRemote(sessionId, remoteToken);
    if (!session) return { ok: false, status: 401, error: 'Invalid or expired remote token.' };
    const validation = validateRemoteCommandPayload(command);
    if (!validation.ok) {
      return { ok: false, status: 400, error: validation.error };
    }
    const payload = `data: ${JSON.stringify({ type: 'command', command, at: Date.now() })}\n\n`;
    for (const res of session.hostListeners) {
      res.write(payload);
    }
    return { ok: true, delivered: session.hostListeners.size };
  }

  function expireSessionForTests(sessionId) {
    const session = sessions.get(sessionId);
    if (session) session.expiresAt = Date.now() - 1000;
  }

  return {
    createSession,
    pairWithCode,
    updateHostState,
    getSessionState,
    registerHostListener,
    dispatchRemoteCommand,
    expireSessionForTests,
  };
}
