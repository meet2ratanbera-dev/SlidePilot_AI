import { randomBytes, randomInt } from 'node:crypto';

const DEFAULT_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const DEFAULT_PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes
const DEDUP_WINDOW_MS = 10_000;

const TRIVIAL_CODES = new Set([
  '000000', '111111', '222222', '333333', '444444', '555555',
  '666666', '777777', '888888', '999999', '123456', '654321',
]);

export const ALLOWED_REMOTE_COMMANDS = new Set([
  'SLIDEPILOT_NAV',
  'SLIDEPILOT_GOTO',
  'SLIDEPILOT_PAUSE',
  'SLIDEPILOT_SCREEN_MODE',
  'SLIDEPILOT_ZOOM',
  'SLIDEPILOT_ZOOM_RESET',
  'SLIDEPILOT_LASER',
  'SLIDEPILOT_PEN_TOOL',
  'SLIDEPILOT_PEN_STROKE',
  'SLIDEPILOT_SPOTLIGHT',
  'SLIDEPILOT_END_PRESENT',
  'SLIDEPILOT_VOICE_TEXT',
]);

export function validateRemoteCommandPayload(command) {
  if (!command || typeof command !== 'object' || !ALLOWED_REMOTE_COMMANDS.has(command.type)) {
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
  if (command.type === 'SLIDEPILOT_SCREEN_MODE') {
    if (!['normal', 'black', 'white'].includes(command.mode)) {
      return { ok: false, error: 'Invalid screen mode.' };
    }
  }
  if (command.type === 'SLIDEPILOT_LASER' || command.type === 'SLIDEPILOT_SPOTLIGHT') {
    const x = Number(command.x ?? 0.5);
    const y = Number(command.y ?? 0.5);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
      return { ok: false, error: 'Pointer coordinates must be normalized between 0 and 1.' };
    }
  }
  if (command.type === 'SLIDEPILOT_PEN_TOOL') {
    if (command.tool && !['freehand', 'highlighter', 'eraser', 'arrow', 'circle', 'underline'].includes(command.tool)) {
      return { ok: false, error: 'Invalid pen tool.' };
    }
    if (command.width !== undefined) {
      const w = Number(command.width);
      if (!Number.isFinite(w) || w < 1 || w > 18) {
        return { ok: false, error: 'Pen stroke width must be between 1 and 18.' };
      }
    }
  }
  if (command.type === 'SLIDEPILOT_PEN_STROKE') {
    if (!['down', 'move', 'up', 'undo', 'clear'].includes(command.action)) {
      return { ok: false, error: 'Invalid pen stroke action.' };
    }
    if (['down', 'move'].includes(command.action)) {
      const x = Number(command.x);
      const y = Number(command.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        return { ok: false, error: 'Stroke coordinates must be normalized between 0 and 1.' };
      }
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

function sanitizeDeviceName(rawName, userAgent = '') {
  const clean = String(rawName || '').trim().replace(/[\r\n<>]/g, '').slice(0, 60);
  if (clean) return clean;
  const ua = String(userAgent || '');
  if (/iphone/i.test(ua)) return 'iPhone Browser';
  if (/ipad/i.test(ua)) return 'iPad Browser';
  if (/android/i.test(ua)) return /chrome/i.test(ua) ? 'Android Chrome' : 'Android Browser';
  if (/macintosh|windows|linux/i.test(ua)) return 'Desktop Browser';
  return 'Smartphone';
}

function sanitizePreview(preview) {
  if (!preview || typeof preview !== 'object') return null;
  const title = String(preview.title || '').slice(0, 140);
  const text = String(preview.text || '').slice(0, 500);
  let imageDataUrl = null;
  if (typeof preview.imageDataUrl === 'string' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(preview.imageDataUrl)) {
    if (preview.imageDataUrl.length <= 220_000) {
      imageDataUrl = preview.imageDataUrl;
    }
  }
  return {
    slideNumber: Number(preview.slideNumber) || 1,
    title,
    text,
    imageDataUrl,
  };
}

export function createRemoteSessionService({
  sessionTtlMs = DEFAULT_SESSION_TTL_MS,
  pairingTtlMs = DEFAULT_PAIRING_TTL_MS,
} = {}) {
  const sessions = new Map();
  const pairingIndex = new Map(); // code -> sessionId
  const tokenIndex = new Map(); // remoteToken -> { sessionId, deviceId }

  function generateSecureCode() {
    for (let i = 0; i < 40; i++) {
      const code = String(randomInt(100000, 1000000));
      if (!TRIVIAL_CODES.has(code) && !pairingIndex.has(code)) {
        return code;
      }
    }
    return String(randomInt(100000, 1000000));
  }

  function cleanupExpired(now = Date.now()) {
    for (const [id, session] of sessions.entries()) {
      if (session.expiresAt <= now) {
        if (session.pairingCode) pairingIndex.delete(session.pairingCode);
        for (const dev of session.devices.values()) {
          tokenIndex.delete(dev.remoteToken);
        }
        closeAllSessionSockets(session, 4000, 'Session expired');
        sessions.delete(id);
      }
    }
  }

  function closeAllSessionSockets(session, code = 1000, reason = 'Session closed') {
    for (const res of session.hostListeners) {
      try { res.end(); } catch {}
    }
    session.hostListeners.clear();
    for (const ws of session.hostSockets) {
      try { ws.close(code, reason); } catch {}
    }
    session.hostSockets.clear();
    for (const dev of session.devices.values()) {
      for (const ws of dev.sockets) {
        try { ws.close(code, reason); } catch {}
      }
      dev.sockets.clear();
    }
  }

  function formatDeviceSummary(dev) {
    return {
      deviceId: dev.deviceId,
      deviceName: dev.deviceName,
      status: dev.status,
      connected: dev.sockets.size > 0 || (Date.now() - dev.lastActivityAt < 15_000),
      connectedAt: dev.connectedAt,
      lastActivityAt: new Date(dev.lastActivityAt).toISOString(),
    };
  }

  function notifyHostDevices(session) {
    const devices = Array.from(session.devices.values()).map(formatDeviceSummary);
    sendToHost(session, {
      type: 'DEVICES_UPDATED',
      remoteEnabled: session.remoteEnabled,
      devices,
      pairingCode: session.pairingCode,
      pairingExpiresAt: session.pairingExpiresAt,
    });
  }

  function sendToHost(session, message) {
    const json = JSON.stringify(message);
    for (const ws of session.hostSockets) {
      try { ws.sendText(json); } catch {}
    }
    const ssePayload = `data: ${json}\n\n`;
    for (const res of session.hostListeners) {
      try { res.write(ssePayload); } catch {}
    }
  }

  function sendToApprovedRemotes(session, message) {
    const json = JSON.stringify(message);
    for (const dev of session.devices.values()) {
      if (dev.status !== 'approved') continue;
      for (const ws of dev.sockets) {
        try { ws.sendText(json); } catch {}
      }
    }
  }

  function createSession(initialState = {}, { hostUserId = null, requireApproval = true } = {}) {
    const now = Date.now();
    cleanupExpired(now);
    const sessionId = randomBytes(12).toString('hex');
    const hostToken = randomBytes(24).toString('hex');
    const pairingCode = generateSecureCode();

    const session = {
      sessionId,
      hostUserId: hostUserId || null,
      hostToken,
      pairingCode,
      pairingExpiresAt: now + pairingTtlMs,
      requireApproval: Boolean(requireApproval),
      remoteEnabled: true,
      devices: new Map(), // deviceId -> device
      hostListeners: new Set(),
      hostSockets: new Set(),
      recentCommandIds: new Map(), // commandId -> timestamp
      state: {
        current: Number(initialState.current) || 1,
        total: Number(initialState.total) || 1,
        title: String(initialState.title || 'Presentation').slice(0, 140),
        notes: String(initialState.notes || '').slice(0, 8000),
        paused: Boolean(initialState.paused),
        screenMode: ['black', 'white'].includes(initialState.screenMode) ? initialState.screenMode : 'normal',
        totalElapsedSec: Number(initialState.totalElapsedSec) || 0,
        slideAspectRatio: Number(initialState.slideAspectRatio) > 0 ? Number(initialState.slideAspectRatio) : 16 / 9,
        activeTool: initialState.activeTool || null,
        currentPreview: sanitizePreview(initialState.currentPreview),
        nextPreview: sanitizePreview(initialState.nextPreview),
      },
      expiresAt: now + sessionTtlMs,
    };

    sessions.set(sessionId, session);
    pairingIndex.set(pairingCode, sessionId);
    return {
      sessionId,
      pairingCode,
      pairingExpiresAt: session.pairingExpiresAt,
      hostToken,
      expiresAt: session.expiresAt,
      remoteEnabled: session.remoteEnabled,
    };
  }

  function regeneratePairingCode(sessionId, hostToken, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    if (session.pairingCode) pairingIndex.delete(session.pairingCode);
    const code = generateSecureCode();
    session.pairingCode = code;
    session.pairingExpiresAt = Date.now() + pairingTtlMs;
    pairingIndex.set(code, session.sessionId);
    notifyHostDevices(session);
    return {
      pairingCode: code,
      pairingExpiresAt: session.pairingExpiresAt,
    };
  }

  function pairWithCode(pairingCode, { deviceName = '', userAgent = '' } = {}) {
    const now = Date.now();
    cleanupExpired(now);
    const normalized = String(pairingCode || '').replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(normalized)) {
      return { ok: false, status: 400, code: 'INVALID_CODE_FORMAT', error: 'Pairing code must be 6 digits.' };
    }

    const sessionId = pairingIndex.get(normalized);
    if (!sessionId) {
      return { ok: false, status: 404, code: 'INVALID_OR_USED_CODE', error: 'Invalid, expired, or already used pairing code.' };
    }
    const session = sessions.get(sessionId);
    if (!session || session.expiresAt <= now) {
      pairingIndex.delete(normalized);
      return { ok: false, status: 404, code: 'SESSION_EXPIRED', error: 'Presentation session has expired.' };
    }
    if (!session.remoteEnabled) {
      return { ok: false, status: 403, code: 'REMOTE_DISABLED', error: 'Remote control is currently disabled by the presenter.' };
    }
    if (session.pairingExpiresAt <= now) {
      pairingIndex.delete(normalized);
      session.pairingCode = null;
      return { ok: false, status: 410, code: 'PAIRING_CODE_EXPIRED', error: 'Pairing code expired. Generate a new code on the laptop.' };
    }

    // Single-use pairing code: consume immediately
    pairingIndex.delete(normalized);
    session.pairingCode = null;

    const deviceId = randomBytes(8).toString('hex');
    const remoteToken = randomBytes(24).toString('hex');
    const initialStatus = session.requireApproval ? 'pending' : 'approved';

    const device = {
      deviceId,
      deviceName: sanitizeDeviceName(deviceName, userAgent),
      remoteToken,
      status: initialStatus,
      sockets: new Set(),
      connectedAt: new Date(now).toISOString(),
      lastActivityAt: now,
    };

    session.devices.set(deviceId, device);
    tokenIndex.set(remoteToken, { sessionId: session.sessionId, deviceId });

    notifyHostDevices(session);
    sendToHost(session, {
      type: 'PAIR_REQUEST',
      device: formatDeviceSummary(device),
    });

    return {
      ok: true,
      sessionId: session.sessionId,
      deviceId,
      deviceName: device.deviceName,
      remoteToken,
      status: device.status,
      requireApproval: session.requireApproval,
      state: device.status === 'approved' ? session.state : { title: session.state.title },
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
    if (!token) return null;
    const mapping = tokenIndex.get(token);
    if (!mapping || mapping.sessionId !== sessionId) return null;
    const session = sessions.get(sessionId);
    if (!session) return null;
    const device = session.devices.get(mapping.deviceId);
    if (!device || device.remoteToken !== token) return null;
    return { session, device };
  }

  function approveDevice(sessionId, hostToken, deviceId, approved = true, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    const device = session.devices.get(deviceId);
    if (!device) return null;

    if (approved) {
      device.status = 'approved';
      device.lastActivityAt = Date.now();
      const msg = JSON.stringify({
        type: 'PAIR_APPROVED',
        deviceId: device.deviceId,
        state: session.state,
      });
      for (const ws of device.sockets) {
        try { ws.sendText(msg); } catch {}
      }
      notifyHostDevices(session);
      return formatDeviceSummary(device);
    }

    // Rejected: revoke immediately
    tokenIndex.delete(device.remoteToken);
    const rejectMsg = JSON.stringify({
      type: 'PAIR_REJECTED',
      error: 'Connection declined by presenter.',
    });
    for (const ws of device.sockets) {
      try {
        ws.sendText(rejectMsg);
        ws.close(4003, 'Connection declined');
      } catch {}
    }
    session.devices.delete(deviceId);
    notifyHostDevices(session);
    return { deviceId, status: 'rejected' };
  }

  function disconnectDevice(sessionId, hostToken, deviceId, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return false;
    const device = session.devices.get(deviceId);
    if (!device) return false;

    tokenIndex.delete(device.remoteToken);
    const msg = JSON.stringify({
      type: 'DEVICE_DISCONNECTED',
      error: 'Disconnected by presenter.',
    });
    for (const ws of device.sockets) {
      try {
        ws.sendText(msg);
        ws.close(4002, 'Disconnected by presenter');
      } catch {}
    }
    session.devices.delete(deviceId);
    notifyHostDevices(session);
    return true;
  }

  function disconnectAllDevices(sessionId, hostToken, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return false;
    for (const devId of Array.from(session.devices.keys())) {
      disconnectDevice(sessionId, hostToken, devId, userId);
    }
    return true;
  }

  function setRemoteEnabled(sessionId, hostToken, enabled, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    session.remoteEnabled = Boolean(enabled);
    if (!session.remoteEnabled) {
      disconnectAllDevices(sessionId, hostToken, userId);
    }
    notifyHostDevices(session);
    return { remoteEnabled: session.remoteEnabled };
  }

  function endSession(sessionId, hostToken, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return false;
    if (session.pairingCode) pairingIndex.delete(session.pairingCode);
    for (const dev of session.devices.values()) {
      tokenIndex.delete(dev.remoteToken);
      const msg = JSON.stringify({ type: 'SESSION_ENDED', error: 'Presentation ended by host.' });
      for (const ws of dev.sockets) {
        try { ws.sendText(msg); } catch {}
      }
    }
    closeAllSessionSockets(session, 1000, 'Presentation ended');
    sessions.delete(sessionId);
    return true;
  }

  function listDevices(sessionId, hostToken, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    return {
      remoteEnabled: session.remoteEnabled,
      pairingCode: session.pairingCode,
      pairingExpiresAt: session.pairingExpiresAt,
      devices: Array.from(session.devices.values()).map(formatDeviceSummary),
    };
  }

  function updateHostState(sessionId, hostToken, statePatch = {}, userId = null) {
    const session = verifyHost(sessionId, hostToken, userId);
    if (!session) return null;
    session.state = {
      ...session.state,
      ...(statePatch.current !== undefined ? { current: Number(statePatch.current) || 1 } : {}),
      ...(statePatch.total !== undefined ? { total: Number(statePatch.total) || 1 } : {}),
      ...(statePatch.title !== undefined ? { title: String(statePatch.title || 'Presentation').slice(0, 140) } : {}),
      ...(statePatch.notes !== undefined ? { notes: String(statePatch.notes || '').slice(0, 8000) } : {}),
      ...(statePatch.paused !== undefined ? { paused: Boolean(statePatch.paused) } : {}),
      ...(statePatch.screenMode !== undefined && ['normal', 'black', 'white'].includes(statePatch.screenMode)
        ? { screenMode: statePatch.screenMode }
        : {}),
      ...(statePatch.totalElapsedSec !== undefined ? { totalElapsedSec: Number(statePatch.totalElapsedSec) || 0 } : {}),
      ...(statePatch.slideAspectRatio !== undefined && Number(statePatch.slideAspectRatio) > 0
        ? { slideAspectRatio: Number(statePatch.slideAspectRatio) }
        : {}),
      ...(statePatch.activeTool !== undefined ? { activeTool: statePatch.activeTool || null } : {}),
      ...(statePatch.currentPreview !== undefined ? { currentPreview: sanitizePreview(statePatch.currentPreview) } : {}),
      ...(statePatch.nextPreview !== undefined ? { nextPreview: sanitizePreview(statePatch.nextPreview) } : {}),
    };

    const includesPreviews =
      statePatch.currentPreview !== undefined || statePatch.nextPreview !== undefined;
    const broadcastState = includesPreviews
      ? session.state
      : {
          current: session.state.current,
          total: session.state.total,
          title: session.state.title,
          notes: session.state.notes,
          paused: session.state.paused,
          screenMode: session.state.screenMode,
          totalElapsedSec: session.state.totalElapsedSec,
          slideAspectRatio: session.state.slideAspectRatio,
          activeTool: session.state.activeTool,
        };

    sendToApprovedRemotes(session, {
      type: 'SLIDE_CHANGED',
      state: broadcastState,
    });
    return session.state;
  }

  function getSessionState(sessionId, token) {
    const hostSession = verifyHost(sessionId, token);
    if (hostSession) {
      return { status: 'host', state: hostSession.state, remoteEnabled: hostSession.remoteEnabled };
    }
    const verified = verifyRemote(sessionId, token);
    if (!verified) return null;
    const { session, device } = verified;
    device.lastActivityAt = Date.now();
    if (device.status !== 'approved') {
      return {
        status: device.status,
        deviceId: device.deviceId,
        state: { title: session.state.title },
      };
    }
    return {
      status: 'approved',
      deviceId: device.deviceId,
      remoteEnabled: session.remoteEnabled,
      state: session.state,
    };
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

  function attachSocket(sessionId, token, role, ws) {
    if (role === 'host') {
      const session = verifyHost(sessionId, token);
      if (!session) return { ok: false, code: 4001, error: 'Unauthorized host token.' };
      session.hostSockets.add(ws);
      ws.onClose(() => {
        session.hostSockets.delete(ws);
      });
      return {
        ok: true,
        role: 'host',
        session,
        devices: Array.from(session.devices.values()).map(formatDeviceSummary),
      };
    }

    const verified = verifyRemote(sessionId, token);
    if (!verified) return { ok: false, code: 4001, error: 'Unauthorized or expired remote token.' };
    const { session, device } = verified;
    device.sockets.add(ws);
    device.lastActivityAt = Date.now();
    notifyHostDevices(session);

    ws.onClose(() => {
      device.sockets.delete(ws);
      notifyHostDevices(session);
    });

    return {
      ok: true,
      role: 'remote',
      session,
      device,
    };
  }

  function dispatchRemoteCommand(sessionId, remoteToken, command, { commandId = null } = {}) {
    const verified = verifyRemote(sessionId, remoteToken);
    if (!verified) return { ok: false, status: 401, error: 'Invalid or expired remote token.' };
    const { session, device } = verified;

    if (!session.remoteEnabled) {
      return { ok: false, status: 403, error: 'Remote control is disabled by the presenter.' };
    }
    if (device.status !== 'approved') {
      return { ok: false, status: 403, error: 'Waiting for presenter approval on the laptop.' };
    }

    const validation = validateRemoteCommandPayload(command);
    if (!validation.ok) {
      return { ok: false, status: 400, error: validation.error };
    }

    const now = Date.now();
    device.lastActivityAt = now;

    // Duplicate-command protection
    if (commandId) {
      const dedupKey = `${device.deviceId}:${commandId}`;
      for (const [k, ts] of session.recentCommandIds.entries()) {
        if (now - ts > DEDUP_WINDOW_MS) session.recentCommandIds.delete(k);
      }
      if (session.recentCommandIds.has(dedupKey)) {
        return { ok: true, duplicate: true, commandId };
      }
      session.recentCommandIds.set(dedupKey, now);
    }

    sendToHost(session, {
      type: 'command',
      command,
      commandId,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      at: now,
    });

    return { ok: true, commandId, delivered: session.hostSockets.size + session.hostListeners.size };
  }

  function expireSessionForTests(sessionId) {
    const session = sessions.get(sessionId);
    if (session) session.expiresAt = Date.now() - 1000;
  }

  function expirePairingCodeForTests(sessionId) {
    const session = sessions.get(sessionId);
    if (session) session.pairingExpiresAt = Date.now() - 1000;
  }

  return {
    createSession,
    regeneratePairingCode,
    pairWithCode,
    approveDevice,
    disconnectDevice,
    disconnectAllDevices,
    setRemoteEnabled,
    endSession,
    listDevices,
    updateHostState,
    getSessionState,
    registerHostListener,
    attachSocket,
    dispatchRemoteCommand,
    expireSessionForTests,
    expirePairingCodeForTests,
  };
}
