import { createHash } from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 1024 * 1024; // 1 MB cap for WS messages
const AUTH_TIMEOUT_MS = 5000;
const HEARTBEAT_INTERVAL_MS = 20_000;

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function tryDecodeFrame(buffer) {
  if (buffer.length < 2) return null;
  const first = buffer[0];
  const second = buffer[1];
  const fin = Boolean(first & 0x80);
  const opcode = first & 0x0f;
  const masked = Boolean(second & 0x80);
  let payloadLen = second & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buffer.length < 4) return null;
    payloadLen = buffer.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buffer.length < 10) return null;
    const bigLen = buffer.readBigUInt64BE(2);
    if (bigLen > BigInt(MAX_FRAME_BYTES)) {
      return { error: 'Frame too large' };
    }
    payloadLen = Number(bigLen);
    offset = 10;
  }

  if (payloadLen > MAX_FRAME_BYTES) {
    return { error: 'Frame exceeds max size' };
  }

  const maskLen = masked ? 4 : 0;
  if (buffer.length < offset + maskLen + payloadLen) return null;

  let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
  if (masked) {
    const mask = buffer.subarray(offset, offset + 4);
    const unmasked = Buffer.allocUnsafe(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      unmasked[i] = payload[i] ^ mask[i % 4];
    }
    payload = unmasked;
  }

  return {
    fin,
    opcode,
    payload,
    bytesConsumed: offset + maskLen + payloadLen,
  };
}

/**
 * Pure Node.js RFC 6455 WebSocket handler for `/ws/remote`.
 * Authentication happens strictly via an initial `AUTH` JSON message — never via URL query parameters.
 */
export function attachRemoteWebSocketServer(server, { remoteService, isOriginAllowed = () => true }) {
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (url.pathname !== '/ws/remote') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    if (!key || upgradeHeader !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n')
    );

    let buffer = Buffer.alloc(0);
    let closed = false;
    let authContext = null;
    const closeListeners = new Set();

    const ws = {
      sendText(str) {
        if (closed || socket.destroyed) return;
        socket.write(encodeWsFrame(0x1, Buffer.from(String(str), 'utf8')));
      },
      sendJson(obj) {
        ws.sendText(JSON.stringify(obj));
      },
      close(code = 1000, reason = '') {
        if (closed) return;
        closed = true;
        const reasonBuf = Buffer.from(String(reason).slice(0, 100), 'utf8');
        const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
        payload.writeUInt16BE(code, 0);
        reasonBuf.copy(payload, 2);
        try {
          if (!socket.destroyed) socket.write(encodeWsFrame(0x8, payload));
        } catch {}
        socket.end();
        for (const cb of closeListeners) {
          try { cb(); } catch {}
        }
      },
      onClose(cb) {
        closeListeners.add(cb);
      },
    };

    const authTimer = setTimeout(() => {
      if (!authContext && !closed) {
        ws.sendJson({ type: 'AUTH_ERROR', error: 'Authentication timeout.' });
        ws.close(4001, 'Auth timeout');
      }
    }, AUTH_TIMEOUT_MS);

    const heartbeatTimer = setInterval(() => {
      if (closed || socket.destroyed) return;
      try {
        socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
      } catch {}
    }, HEARTBEAT_INTERVAL_MS);

    function cleanup() {
      clearTimeout(authTimer);
      clearInterval(heartbeatTimer);
      if (!closed) {
        closed = true;
        for (const cb of closeListeners) {
          try { cb(); } catch {}
        }
      }
    }

    socket.on('close', cleanup);
    socket.on('error', cleanup);

    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > MAX_FRAME_BYTES * 2) {
        ws.close(1009, 'Buffer limit exceeded');
        return;
      }

      while (buffer.length >= 2) {
        const frame = tryDecodeFrame(buffer);
        if (!frame) break;
        if (frame.error) {
          ws.close(1009, frame.error);
          return;
        }
        buffer = buffer.subarray(frame.bytesConsumed);

        if (frame.opcode === 0x8) {
          ws.close(1000, 'Closed');
          return;
        }
        if (frame.opcode === 0x9) {
          if (!socket.destroyed) socket.write(encodeWsFrame(0xA, frame.payload));
          continue;
        }
        if (frame.opcode === 0xA) continue; // Pong
        if (frame.opcode !== 0x1 && frame.opcode !== 0x0) continue;

        let msg;
        try {
          msg = JSON.parse(frame.payload.toString('utf8'));
        } catch {
          ws.sendJson({ type: 'ERROR', error: 'Malformed JSON message.' });
          continue;
        }

        if (!authContext) {
          if (msg?.type !== 'AUTH') {
            ws.sendJson({ type: 'AUTH_ERROR', error: 'First message must be AUTH.' });
            ws.close(4001, 'Unauthenticated');
            return;
          }
          const attached = remoteService.attachSocket(msg.sessionId, msg.token, msg.role, ws);
          if (!attached.ok) {
            ws.sendJson({ type: 'AUTH_ERROR', error: attached.error });
            ws.close(attached.code || 4001, attached.error);
            return;
          }
          clearTimeout(authTimer);
          authContext = {
            role: attached.role,
            sessionId: msg.sessionId,
            token: msg.token,
            deviceId: attached.device?.deviceId || null,
          };
          ws.sendJson({
            type: 'AUTH_OK',
            role: attached.role,
            sessionId: msg.sessionId,
            remoteEnabled: attached.session.remoteEnabled,
            ...(attached.role === 'host'
              ? {
                  devices: attached.devices,
                  pairingCode: attached.session.pairingCode,
                  pairingExpiresAt: attached.session.pairingExpiresAt,
                }
              : {
                  deviceId: attached.device.deviceId,
                  deviceStatus: attached.device.status,
                  state: attached.device.status === 'approved'
                    ? attached.session.state
                    : { title: attached.session.state.title },
                }),
          });
          continue;
        }

        // Authenticated messages
        if (msg?.type === 'PING') {
          ws.sendJson({ type: 'PONG', at: Date.now() });
          continue;
        }

        if (authContext.role === 'host') {
          if (msg.type === 'STATE_UPDATE') {
            remoteService.updateHostState(authContext.sessionId, authContext.token, msg.state || {});
          } else if (msg.type === 'APPROVE_DEVICE') {
            remoteService.approveDevice(authContext.sessionId, authContext.token, msg.deviceId, true);
          } else if (msg.type === 'REJECT_DEVICE') {
            remoteService.approveDevice(authContext.sessionId, authContext.token, msg.deviceId, false);
          } else if (msg.type === 'DISCONNECT_DEVICE') {
            remoteService.disconnectDevice(authContext.sessionId, authContext.token, msg.deviceId);
          } else if (msg.type === 'DISCONNECT_ALL') {
            remoteService.disconnectAllDevices(authContext.sessionId, authContext.token);
          } else if (msg.type === 'REGENERATE_CODE') {
            const regen = remoteService.regeneratePairingCode(authContext.sessionId, authContext.token);
            if (regen) ws.sendJson({ type: 'CODE_REGENERATED', ...regen });
          } else if (msg.type === 'TOGGLE_REMOTE') {
            remoteService.setRemoteEnabled(authContext.sessionId, authContext.token, msg.enabled);
          } else if (msg.type === 'END_SESSION') {
            remoteService.endSession(authContext.sessionId, authContext.token);
          }
          continue;
        }

        if (authContext.role === 'remote' && msg.type === 'COMMAND') {
          const result = remoteService.dispatchRemoteCommand(authContext.sessionId, authContext.token, msg.command, {
            commandId: msg.commandId || null,
          });
          ws.sendJson({
            type: 'COMMAND_ACK',
            commandId: msg.commandId || null,
            ...result,
          });
        }
      }
    });
  });
}
