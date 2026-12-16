import { randomBytes, randomInt } from 'node:crypto';

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const ALLOWED_COMMANDS = new Set([
  'SLIDEPILOT_NAV',
  'SLIDEPILOT_GOTO',
  'SLIDEPILOT_PAUSE',
  'SLIDEPILOT_ZOOM',
  'SLIDEPILOT_ZOOM_RESET',
  'SLIDEPILOT_LASER',
  'SLIDEPILOT_VOICE_TEXT',
]);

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

  function createSession(initialState = {}) {
    cleanupExpired();
    const sessionId = randomBytes(12).toString('hex');
    const hostToken = randomBytes(24).toString('hex');
    const pairingCode = String(randomInt(100000, 999999));

    const session = {
      sessionId,
      hostToken,
      pairingCode,
      remoteTokens: new Set(),
      hostListeners: new Set(),
      state: {
        current: initialState.current || 1,
        total: initialState.total || 1,
        title: initialState.title || 'Presentation',
        paused: Boolean(initialState.paused),
        totalElapsedSec: initialState.totalElapsedSec || 0,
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
    if (!session) return null;

    const remoteToken = randomBytes(24).toString('hex');
    session.remoteTokens.add(remoteToken);
    return {
      sessionId: session.sessionId,
      remoteToken,
      state: session.state,
      expiresAt: session.expiresAt,
    };
  }

  function verifyHost(sessionId, token) {
    const session = sessions.get(sessionId);
    if (!session || !token || session.hostToken !== token) return null;
    return session;
  }

  function verifyRemote(sessionId, token) {
    const session = sessions.get(sessionId);
    if (!session || !token || !session.remoteTokens.has(token)) return null;
    return session;
  }

  function updateHostState(sessionId, hostToken, statePatch) {
    const session = verifyHost(sessionId, hostToken);
    if (!session) return null;
    session.state = { ...session.state, ...statePatch };
    return session.state;
  }

  function getSessionState(sessionId, token) {
    const session = verifyRemote(sessionId, token) || verifyHost(sessionId, token);
    return session ? session.state : null;
  }

  function registerHostListener(sessionId, hostToken, res) {
    const session = verifyHost(sessionId, hostToken);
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
    if (!command?.type || !ALLOWED_COMMANDS.has(command.type)) {
      return { ok: false, status: 400, error: 'Unsupported remote command.' };
    }
    const payload = `data: ${JSON.stringify({ type: 'command', command, at: Date.now() })}\n\n`;
    for (const res of session.hostListeners) {
      res.write(payload);
    }
    return { ok: true, delivered: session.hostListeners.size };
  }

  return {
    createSession,
    pairWithCode,
    updateHostState,
    getSessionState,
    registerHostListener,
    dispatchRemoteCommand,
  };
}
