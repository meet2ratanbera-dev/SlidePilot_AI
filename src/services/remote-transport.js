/**
 * Modular Real-Time Remote Transport Layer (WebSocket primary + HTTP fallback).
 * Supports both Local Wi-Fi Mode (same-origin / LAN) and optional Internet Mode (HTTPS/WSS backend).
 */

export function normalizeBackendOrigin(
  rawUrl,
  fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : ''
) {
  const input = String(rawUrl || '').trim();
  if (!input) return fallbackOrigin;
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error('Invalid backend URL.');
  }
  const isLocal =
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === 'localhost' ||
    parsed.hostname.startsWith('192.168.') ||
    parsed.hostname.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname);

  if (!isLocal && parsed.protocol !== 'https:') {
    throw new Error('Internet Mode requires an HTTPS backend URL (https://...) for encrypted transport.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Backend URL must start with http:// or https://.');
  }
  return parsed.origin;
}

export function buildWsUrl(httpOrigin) {
  const url = new URL(httpOrigin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/remote';
  url.search = '';
  return url.toString();
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 12_000) {
  if (typeof AbortController === 'undefined' || !timeoutMs) {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function createHostRemoteTransport({
  backendOrigin = window.location.origin,
  sessionId,
  hostToken,
  onCommand,
  onPairRequest,
  onDevicesUpdated,
  onStatusChange,
}) {
  const cleanOrigin = normalizeBackendOrigin(backendOrigin, window.location.origin);
  let ws = null;
  let closed = false;
  let reconnectTimer = null;
  let pingTimer = null;
  let attempts = 0;
  let mode = 'connecting';

  function setStatus(nextMode, detail = '') {
    mode = nextMode;
    onStatusChange?.({ mode: nextMode, detail });
  }

  function connect() {
    if (closed) return;
    clearTimeout(reconnectTimer);
    const wsUrl = buildWsUrl(cleanOrigin);

    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempts = 0;
      ws.send(JSON.stringify({
        type: 'AUTH',
        role: 'host',
        sessionId,
        token: hostToken,
      }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'PING' }));
        }
      }, 18_000);
    };

    ws.onmessage = event => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'AUTH_OK') {
          setStatus('websocket', 'Real-time WebSocket active');
          onDevicesUpdated?.({
            devices: msg.devices || [],
            remoteEnabled: msg.remoteEnabled,
            pairingCode: msg.pairingCode,
            pairingExpiresAt: msg.pairingExpiresAt,
          });
          return;
        }
        if (msg.type === 'command' && msg.command) {
          onCommand?.(msg);
          return;
        }
        if (msg.type === 'PAIR_REQUEST') {
          onPairRequest?.(msg.device);
          return;
        }
        if (msg.type === 'DEVICES_UPDATED' || msg.type === 'CODE_REGENERATED') {
          onDevicesUpdated?.(msg);
          return;
        }
      } catch {}
    };

    ws.onclose = () => {
      clearInterval(pingTimer);
      if (!closed) scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  function scheduleReconnect() {
    if (closed) return;
    const delay = Math.min(8000, 800 * (2 ** Math.min(attempts, 3)));
    attempts += 1;
    setStatus('reconnecting', 'Reconnecting WebSocket…');
    reconnectTimer = setTimeout(connect, delay);
  }

  function sendWs(payload) {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  async function apiPost(path, body = {}) {
    const res = await fetchWithTimeout(
      `${cleanOrigin}${path}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({ sessionId, ...body }),
      },
      12_000
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  connect();

  return {
    getMode: () => mode,
    sendState(state) {
      if (!sendWs({ type: 'STATE_UPDATE', state })) {
        apiPost('/api/remote/state', { state }).catch(() => {});
      }
    },
    async approveDevice(deviceId, approved = true) {
      if (!sendWs({ type: approved ? 'APPROVE_DEVICE' : 'REJECT_DEVICE', deviceId })) {
        return apiPost('/api/remote/devices/approve', { deviceId, approved });
      }
    },
    async disconnectDevice(deviceId) {
      if (!sendWs({ type: 'DISCONNECT_DEVICE', deviceId })) {
        return apiPost('/api/remote/devices/disconnect', { deviceId });
      }
    },
    async disconnectAll() {
      if (!sendWs({ type: 'DISCONNECT_ALL' })) {
        return apiPost('/api/remote/devices/disconnect', { all: true });
      }
    },
    async regenerateCode() {
      return apiPost('/api/remote/code', {});
    },
    async toggleRemote(enabled) {
      if (!sendWs({ type: 'TOGGLE_REMOTE', enabled })) {
        return apiPost('/api/remote/toggle', { enabled });
      }
    },
    async endSession() {
      closed = true;
      clearTimeout(reconnectTimer);
      clearInterval(pingTimer);
      if (!sendWs({ type: 'END_SESSION' })) {
        await apiPost('/api/remote/end', {}).catch(() => {});
      }
      try { ws?.close(1000, 'Session ended'); } catch {}
    },
    close() {
      closed = true;
      clearTimeout(reconnectTimer);
      clearInterval(pingTimer);
      try { ws?.close(1000, 'Closed'); } catch {}
    },
  };
}

export function createSmartphoneTransport({
  backendOrigin = window.location.origin,
  sessionId,
  remoteToken,
  onStateUpdate,
  onApproved,
  onRejected,
  onDisconnected,
  onStatusChange,
}) {
  const cleanOrigin = normalizeBackendOrigin(backendOrigin, window.location.origin);
  let ws = null;
  let closed = false;
  let reconnectTimer = null;
  let pollTimer = null;
  let pingTimer = null;
  let attempts = 0;
  let cmdSeq = 0;
  let pollInFlight = false;
  let approvedNotified = false;

  function setStatus(transportState, detail = '') {
    onStatusChange?.({ transportState, detail });
  }

  function notifyApprovedOnce(state) {
    if (!approvedNotified) {
      approvedNotified = true;
      onApproved?.(state);
    }
    if (state) onStateUpdate?.(state);
  }

  function startHttpFallbackPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      if (closed || ws?.readyState === WebSocket.OPEN || pollInFlight) return;
      pollInFlight = true;
      try {
        const res = await fetchWithTimeout(
          `${cleanOrigin}/api/remote/state?sessionId=${encodeURIComponent(sessionId)}`,
          {
            headers: { Authorization: `Bearer ${remoteToken}` },
          },
          8000
        );
        if (res.status === 401) {
          stopAndNotifyDisconnect('Session expired or disconnected by presenter.');
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === 'approved' && data.state) {
          notifyApprovedOnce(data.state);
        }
      } catch {} finally {
        pollInFlight = false;
      }
    }, 1800);
  }

  function stopAndNotifyDisconnect(reason) {
    closed = true;
    clearTimeout(reconnectTimer);
    clearInterval(pollTimer);
    clearInterval(pingTimer);
    try { ws?.close(); } catch {}
    onDisconnected?.(reason);
  }

  function connect() {
    if (closed) return;
    clearTimeout(reconnectTimer);
    const wsUrl = buildWsUrl(cleanOrigin);

    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setStatus('http-fallback', 'Using HTTP fallback');
      startHttpFallbackPolling();
      return;
    }

    ws.onopen = () => {
      attempts = 0;
      ws.send(JSON.stringify({
        type: 'AUTH',
        role: 'remote',
        sessionId,
        token: remoteToken,
      }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'PING' }));
        }
      }, 18_000);
    };

    ws.onmessage = event => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'AUTH_OK') {
          setStatus('connected', 'Live WebSocket');
          if (msg.deviceStatus === 'approved') {
            notifyApprovedOnce(msg.state);
          }
          return;
        }
        if (msg.type === 'PAIR_APPROVED') {
          setStatus('connected', 'Live WebSocket');
          notifyApprovedOnce(msg.state);
          return;
        }
        if (msg.type === 'PAIR_REJECTED') {
          closed = true;
          clearTimeout(reconnectTimer);
          clearInterval(pollTimer);
          clearInterval(pingTimer);
          onRejected?.(msg.error || 'Connection declined by presenter.');
          return;
        }
        if (msg.type === 'DEVICE_DISCONNECTED' || msg.type === 'SESSION_ENDED') {
          stopAndNotifyDisconnect(msg.error || 'Disconnected by presenter.');
          return;
        }
        if (msg.type === 'SLIDE_CHANGED' && msg.state) {
          onStateUpdate?.(msg.state);
          return;
        }
        if (msg.type === 'AUTH_ERROR') {
          stopAndNotifyDisconnect(msg.error || 'Unauthorized or expired session.');
        }
      } catch {}
    };

    ws.onclose = event => {
      clearInterval(pingTimer);
      if (closed) return;
      if (event.code === 4001 || event.code === 4002 || event.code === 4003) {
        stopAndNotifyDisconnect(event.reason || 'Remote session closed.');
        return;
      }
      scheduleReconnect();
    };

    ws.onerror = () => {
      // handled by onclose
    };
  }

  function scheduleReconnect() {
    if (closed) return;
    const delay = Math.min(8000, 900 * (2 ** Math.min(attempts, 3)));
    attempts += 1;
    setStatus('reconnecting', 'Reconnecting…');
    startHttpFallbackPolling();
    reconnectTimer = setTimeout(connect, delay);
  }

  async function sendCommand(command) {
    if (closed) return { ok: false };
    cmdSeq += 1;
    const commandId = `${Date.now()}-${cmdSeq}`;

    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'COMMAND', commandId, command }));
      return { ok: true, transport: 'ws', commandId };
    }

    try {
      const res = await fetchWithTimeout(
        `${cleanOrigin}/api/remote/command`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${remoteToken}`,
          },
          body: JSON.stringify({ sessionId, commandId, command }),
        },
        8000
      );
      if (res.status === 401) {
        stopAndNotifyDisconnect('Remote session expired or ended.');
        return { ok: false };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, ...data };
    } catch {
      setStatus('reconnecting', 'Network interrupted — retrying');
      return { ok: false };
    }
  }

  connect();
  startHttpFallbackPolling();

  return {
    sendCommand,
    disconnect() {
      closed = true;
      clearTimeout(reconnectTimer);
      clearInterval(pollTimer);
      clearInterval(pingTimer);
      try { ws?.close(1000, 'User disconnected'); } catch {}
    },
  };
}
