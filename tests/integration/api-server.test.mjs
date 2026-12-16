import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiServer } from '../../server/index.js';

function createMockRegistry({ configured = true } = {}) {
  const provider = {
    id: 'gemini',
    name: 'Google Gemini',
    model: 'gemini-4-hydrogen',
    isConfigured: () => configured,
    async generateText({ prompt }) {
      if (prompt.includes('Return JSON:')) {
        return JSON.stringify({ type: 'SLIDEPILOT_GOTO', page: 4, label: 'Go to slide 4' });
      }
      return 'Mocked Gemini response';
    },
    async *streamText() {
      yield 'Hello ';
      yield 'from Gemini';
    },
  };
  return {
    getProvider: () => provider,
    getStatus: () => ({
      activeProvider: provider.id,
      activeModel: provider.model,
      configured,
      providers: [{ id: 'gemini', name: 'Google Gemini', model: 'gemini-4-hydrogen', configured }],
    }),
  };
}

async function startTestServer(registry) {
  const server = createApiServer({ config: { port: 0, aiProvider: 'gemini' }, registry });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

test('API health and AI status never expose secret keys', async () => {
  const { server, baseUrl } = await startTestServer(createMockRegistry({ configured: false }));
  try {
    const res = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.configured, false);
    assert.equal(JSON.stringify(body).includes('apiKey'), false);

    const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Explain slide 1' }),
    });
    assert.equal(chatRes.status, 503);
    const chatErr = await chatRes.json();
    assert.equal(chatErr.code, 'AI_NOT_CONFIGURED');
  } finally {
    server.close();
  }
});

test('API streams AI chat, speaker notes, and intent classification with configured provider', async () => {
  const { server, baseUrl } = await startTestServer(createMockRegistry({ configured: true }));
  try {
    const sseRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Summarize', context: { presentationName: 'Demo', currentSlide: 1, totalSlides: 5 }, stream: true }),
    });
    assert.equal(sseRes.status, 200);
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('"delta":"Hello "'));
    assert.ok(sseText.includes('"done":true'));

    const intentRes = await fetch(`${baseUrl}/api/ai/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'jump ahead to the fourth slide', currentSlide: 1, totalSlides: 5 }),
    });
    const intentJson = await intentRes.json();
    assert.deepEqual(intentJson.match.action, { type: 'SLIDEPILOT_GOTO', page: 4 });
  } finally {
    server.close();
  }
});

test('Mobile remote session pairing enforces bearer tokens and allowed commands', async () => {
  const { server, baseUrl } = await startTestServer(createMockRegistry({ configured: false }));
  try {
    const createRes = await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: { current: 2, total: 10, title: 'Roadmap' } }),
    });
    assert.equal(createRes.status, 201);
    const hostSession = await createRes.json();
    assert.match(hostSession.pairingCode, /^\d{6}$/);

    const pairRes = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: hostSession.pairingCode, deviceName: 'Test Phone' }),
    });
    assert.equal(pairRes.status, 200);
    const paired = await pairRes.json();
    assert.equal(paired.status, 'pending');

    // Pending device cannot send commands until presenter approves
    const pendingCmd = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.remoteToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'SLIDEPILOT_NAV', delta: 1 } }),
    });
    assert.equal(pendingCmd.status, 403);

    // Presenter approves device
    const approveRes = await fetch(`${baseUrl}/api/remote/devices/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostSession.hostToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, deviceId: paired.deviceId, approved: true }),
    });
    assert.equal(approveRes.status, 200);

    const stateRes = await fetch(`${baseUrl}/api/remote/state?sessionId=${paired.sessionId}`, {
      headers: { Authorization: `Bearer ${paired.remoteToken}` },
    });
    assert.equal(stateRes.status, 200);
    assert.equal((await stateRes.json()).state.current, 2);

    const badAuth = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid-token' },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'SLIDEPILOT_NAV', delta: 1 } }),
    });
    assert.equal(badAuth.status, 401);

    const badCmd = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.remoteToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'DELETE_ALL' } }),
    });
    assert.equal(badCmd.status, 400);

    const goodCmd = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.remoteToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'SLIDEPILOT_NAV', delta: 1 } }),
    });
    assert.equal(goodCmd.status, 200);
  } finally {
    server.close();
  }
});
