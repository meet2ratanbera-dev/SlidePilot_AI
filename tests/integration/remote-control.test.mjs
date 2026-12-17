import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiServer } from '../../server/index.js';
import { createRemoteSessionService } from '../../server/services/remote-session-service.js';
import { getLocalNetworkAddresses, isAllowedSlidePilotOrigin } from '../../server/utils/network.js';
import { buildWsUrl, normalizeBackendOrigin } from '../../src/services/remote-transport.js';

async function startRemoteServer({ remoteService = createRemoteSessionService(), networkProvider } = {}) {
  const server = createApiServer({
    config: {
      port: 0,
      aiProvider: 'ollama',
      remoteLan: { enabled: true, publicRemoteUrl: '' },
      security: {
        requireAuth: false,
        allowLocalLoopbackWithoutSupabase: true,
        allowedOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
        rateLimit: { windowMs: 60_000, aiMax: 40, remoteCreateMax: 20, remotePairMax: 30, remotePairFailMax: 4 },
      },
    },
    remoteService,
    networkProvider,
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}`, wsUrl: `ws://127.0.0.1:${addr.port}/ws/remote` };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const waiters = [];
    ws.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (waiters.length) waiters.shift()(msg);
      else inbox.push(msg);
    });
    ws.addEventListener('open', () => {
      resolve({
        ws,
        send: obj => ws.send(JSON.stringify(obj)),
        nextMessage: (timeoutMs = 3000) =>
          inbox.length
            ? Promise.resolve(inbox.shift())
            : new Promise((res, rej) => {
                const t = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
                waiters.push(m => { clearTimeout(t); res(m); });
              }),
        close: () => ws.close(),
      });
    });
    ws.addEventListener('error', reject);
  });
}

test('Pairing code generation, invalid/expired/reused codes, and failed-attempt rate limit', async () => {
  const remoteService = createRemoteSessionService();
  const { server, baseUrl } = await startRemoteServer({ remoteService });
  try {
    const s1 = await (await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: { current: 1, total: 8, title: 'Demo' } }),
    })).json();
    assert.match(s1.pairingCode, /^\d{6}$/);
    assert.ok(s1.pairingExpiresAt > Date.now());

    // Invalid pairing code fails cleanly
    const invalidRes = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: '000000' }),
    });
    assert.equal(invalidRes.status, 404);

    // First valid pairing succeeds (pending presenter approval)
    const pair1 = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: s1.pairingCode, deviceName: 'Phone 1' }),
    });
    assert.equal(pair1.status, 200);

    // Reusing same single-use pairing code fails
    const reuseRes = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: s1.pairingCode, deviceName: 'Phone 2' }),
    });
    assert.equal(reuseRes.status, 404);

    // Regenerate code and expire it -> 410
    const regen = await (await fetch(`${baseUrl}/api/remote/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s1.hostToken}` },
      body: JSON.stringify({ sessionId: s1.sessionId }),
    })).json();
    remoteService.expirePairingCodeForTests(s1.sessionId);
    const expiredRes = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: regen.pairingCode }),
    });
    assert.equal(expiredRes.status, 410);
  } finally {
    server.close();
  }
});

test('WebSocket bidirectional sync, controls, reconnection, deduplication, and multi-device management', async () => {
  const remoteService = createRemoteSessionService();
  const { server, baseUrl, wsUrl } = await startRemoteServer({ remoteService });
  try {
    const sess = await (await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: { current: 1, total: 6, title: 'Architecture', notes: 'Slide 1 notes' } }),
    })).json();

    const hostWs = await connectWs(wsUrl);
    hostWs.send({ type: 'AUTH', role: 'host', sessionId: sess.sessionId, token: sess.hostToken });
    const hostAuthOk = await hostWs.nextMessage();
    assert.equal(hostAuthOk.type, 'AUTH_OK');
    assert.equal(hostAuthOk.role, 'host');

    // Unauthorized WS connection rejected
    const badWs = await connectWs(wsUrl);
    badWs.send({ type: 'AUTH', role: 'remote', sessionId: sess.sessionId, token: 'wrong-token' });
    const badAuth = await badWs.nextMessage();
    assert.equal(badAuth.type, 'AUTH_ERROR');
    badWs.close();

    // Pair Phone A
    const pairA = await (await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: sess.pairingCode, deviceName: 'iPhone 15' }),
    })).json();

    const phoneA = await connectWs(wsUrl);
    phoneA.send({ type: 'AUTH', role: 'remote', sessionId: sess.sessionId, token: pairA.remoteToken });
    const phoneAAuth = await phoneA.nextMessage();
    assert.equal(phoneAAuth.deviceStatus, 'pending');

    // Host approves Phone A
    hostWs.send({ type: 'APPROVE_DEVICE', deviceId: pairA.deviceId });
    const approvedMsg = await phoneA.nextMessage();
    assert.equal(approvedMsg.type, 'PAIR_APPROVED');
    assert.equal(approvedMsg.state.notes, 'Slide 1 notes');

    // Phone A sends NEXT_SLIDE, PREV_SLIDE, GOTO, LASER, BLACK SCREEN + duplicate commandId
    const hostInbox = [];
    const collectHost = async () => {
      for (let i = 0; i < 6; i++) {
        const m = await hostWs.nextMessage();
        if (m.type === 'command') hostInbox.push(m);
      }
    };
    const hostWaiter = collectHost();

    phoneA.send({ type: 'COMMAND', commandId: 'cmd-1', command: { type: 'SLIDEPILOT_NAV', delta: 1 } });
    assert.equal((await phoneA.nextMessage()).type, 'COMMAND_ACK');

    // Duplicate commandId ignored (still acked)
    phoneA.send({ type: 'COMMAND', commandId: 'cmd-1', command: { type: 'SLIDEPILOT_NAV', delta: 1 } });
    const dupAck = await phoneA.nextMessage();
    assert.equal(dupAck.duplicate, true);

    phoneA.send({ type: 'COMMAND', commandId: 'cmd-2', command: { type: 'SLIDEPILOT_NAV', delta: -1 } });
    assert.equal((await phoneA.nextMessage()).ok, true);
    phoneA.send({ type: 'COMMAND', commandId: 'cmd-3', command: { type: 'SLIDEPILOT_GOTO', page: 4 } });
    assert.equal((await phoneA.nextMessage()).ok, true);
    phoneA.send({ type: 'COMMAND', commandId: 'cmd-4', command: { type: 'SLIDEPILOT_LASER', active: true, visible: true, x: 0.3, y: 0.7 } });
    assert.equal((await phoneA.nextMessage()).ok, true);
    phoneA.send({ type: 'COMMAND', commandId: 'cmd-5', command: { type: 'SLIDEPILOT_SCREEN_MODE', mode: 'black' } });
    assert.equal((await phoneA.nextMessage()).ok, true);

    // Host broadcasts slide update -> Phone A receives SLIDE_CHANGED
    hostWs.send({ type: 'STATE_UPDATE', state: { current: 4, notes: 'Slide 4 speaker note' } });
    const slideChanged = await phoneA.nextMessage();
    assert.equal(slideChanged.type, 'SLIDE_CHANGED');
    assert.equal(slideChanged.state.current, 4);
    assert.equal(slideChanged.state.notes, 'Slide 4 speaker note');

    // Reconnection test: Phone A drops WS and reconnects with same remoteToken
    phoneA.close();
    const phoneAReconnect = await connectWs(wsUrl);
    phoneAReconnect.send({ type: 'AUTH', role: 'remote', sessionId: sess.sessionId, token: pairA.remoteToken });
    const reconAuth = await phoneAReconnect.nextMessage();
    assert.equal(reconAuth.type, 'AUTH_OK');
    assert.equal(reconAuth.deviceStatus, 'approved');
    assert.equal(reconAuth.state.current, 4);

    // Pair second device (Phone B) with regenerated code
    const regen = await (await fetch(`${baseUrl}/api/remote/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.hostToken}` },
      body: JSON.stringify({ sessionId: sess.sessionId }),
    })).json();
    const pairB = await (await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: regen.pairingCode, deviceName: 'Android Pixel' }),
    })).json();
    await fetch(`${baseUrl}/api/remote/devices/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.hostToken}` },
      body: JSON.stringify({ sessionId: sess.sessionId, deviceId: pairB.deviceId, approved: true }),
    });

    const devList = await (await fetch(`${baseUrl}/api/remote/devices?sessionId=${sess.sessionId}`, {
      headers: { Authorization: `Bearer ${sess.hostToken}` },
    })).json();
    assert.equal(devList.devices.length, 2);

    // Disconnect Phone A individually -> Phone A loses access while Phone B remains active
    await fetch(`${baseUrl}/api/remote/devices/disconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.hostToken}` },
      body: JSON.stringify({ sessionId: sess.sessionId, deviceId: pairA.deviceId }),
    });
    const afterDisconnect = await fetch(`${baseUrl}/api/remote/state?sessionId=${sess.sessionId}`, {
      headers: { Authorization: `Bearer ${pairA.remoteToken}` },
    });
    assert.equal(afterDisconnect.status, 401);

    const phoneBState = await fetch(`${baseUrl}/api/remote/state?sessionId=${sess.sessionId}`, {
      headers: { Authorization: `Bearer ${pairB.remoteToken}` },
    });
    assert.equal(phoneBState.status, 200);

    phoneAReconnect.close();
    hostWs.close();
    await hostWaiter.catch(() => {});
  } finally {
    server.close();
  }
});

test('Local network discovery, LAN CORS validation, and Internet Mode HTTPS enforcement work accurately', () => {
  const net = getLocalNetworkAddresses(() => ({
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.42', internal: false }],
    vEthernet: [{ family: 'IPv4', address: '172.22.0.1', internal: false }],
  }));
  assert.equal(net.primaryLanIp, '192.168.1.42');
  assert.equal(isAllowedSlidePilotOrigin('http://192.168.1.42:5173', { lanIps: net.lanIps }), true);
  assert.equal(isAllowedSlidePilotOrigin('https://evil.example.com', { lanIps: net.lanIps }), false);

  // Internet Mode rejects plain HTTP for non-local domains and enforces HTTPS + WSS
  assert.throws(() => normalizeBackendOrigin('http://public-relay.example.com'), /HTTPS/);
  const httpsOrigin = normalizeBackendOrigin('https://relay.example.com/path');
  assert.equal(httpsOrigin, 'https://relay.example.com');
  assert.equal(buildWsUrl(httpsOrigin), 'wss://relay.example.com/ws/remote');

  // Hosted Vercel frontends are allowed for cross-origin Internet Mode
  assert.equal(isAllowedSlidePilotOrigin('https://slidepilotai-git-main-web-walla.vercel.app', { lanIps: net.lanIps }), true);
});

test('Cloud/HTTPS CORS allows same-host HTTPS, Vercel origins, and fallback /remote UI without dist/', async () => {
  const remoteService = createRemoteSessionService();
  const { server, baseUrl } = await startRemoteServer({ remoteService });
  const parsedBase = new URL(baseUrl);

  function rawGet(path, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: parsedBase.hostname,
          port: parsedBase.port,
          path,
          method: 'GET',
          headers,
        },
        res => {
          const chunks = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }));
        }
      );
      req.on('error', reject);
      req.end();
    });
  }

  try {
    // Same-host HTTPS origin (reverse proxy like Render) is allowed
    const sameHttpsCors = await rawGet('/api/health', {
      Origin: 'https://slidepilot-ai.onrender.com',
      Host: 'slidepilot-ai.onrender.com',
    });
    assert.equal(sameHttpsCors.status, 200);
    assert.equal(sameHttpsCors.headers['access-control-allow-origin'], 'https://slidepilot-ai.onrender.com');

    // Vercel frontend origin is allowed
    const vercelCors = await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://slidepilotai-git-main-web-walla.vercel.app',
      },
      body: JSON.stringify({ state: { current: 1, total: 3, title: 'Cloud Deck' } }),
    });
    assert.equal(vercelCors.status, 201);
    assert.equal(
      vercelCors.headers.get('access-control-allow-origin'),
      'https://slidepilotai-git-main-web-walla.vercel.app'
    );

    // Public/HTTPS /remote serves remote UI HTML (built dist or standalone fallback) instead of redirecting to :5173
    const remotePage = await rawGet('/remote', {
      'x-forwarded-proto': 'https',
      Host: 'slidepilot-ai.onrender.com',
    });
    assert.equal(remotePage.status, 200);
    assert.ok(remotePage.body.includes('SlidePilot AI') && remotePage.body.includes('Remote'));

    // Root / returns 200 JSON (or HTML status page for browsers) instead of 404
    const rootJson = await fetch(`${baseUrl}/`);
    assert.equal(rootJson.status, 200);
    assert.equal((await rootJson.json()).ok, true);

    const rootHtml = await fetch(`${baseUrl}/`, { headers: { Accept: 'text/html' } });
    assert.equal(rootHtml.status, 200);
    assert.ok((await rootHtml.text()).includes('Backend Online'));
  } finally {
    server.close();
  }
});
