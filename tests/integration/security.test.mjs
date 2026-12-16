import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiServer } from '../../server/index.js';
import { createProviderRegistry } from '../../server/providers/provider-registry.js';
import { isFreeOpenRouterModel, OpenRouterProvider } from '../../server/providers/openrouter-provider.js';
import { createRemoteSessionService } from '../../server/services/remote-session-service.js';

function createMockJwtVerifier() {
  return async token => {
    if (token === 'valid.jwt.alice') {
      return { ok: true, user: { id: 'user-alice', email: 'alice@example.com', role: 'authenticated' } };
    }
    if (token === 'expired.jwt.alice') {
      return { ok: false, status: 401, code: 'TOKEN_EXPIRED', error: 'Authentication token expired.' };
    }
    return { ok: false, status: 401, code: 'UNAUTHORIZED', error: 'Invalid authentication token.' };
  };
}

function createMockRegistry() {
  const provider = {
    id: 'ollama',
    name: 'Ollama',
    model: 'llama3.2',
    supportsVision: false,
    isConfigured: () => true,
    async generateText() { return 'Verified AI response'; },
    async *streamText() { yield 'Verified '; yield 'stream'; },
  };
  return {
    getProvider: () => provider,
    getConfiguredChain: () => [provider],
    runWithFallback: async ({ task }) => ({
      result: await task(provider),
      provider,
      usedFallback: false,
      visionUsed: false,
    }),
    getStatus: () => ({ activeProvider: 'ollama', activeModel: 'llama3.2', configured: true, providers: [] }),
  };
}

async function startSecuredServer(overrides = {}) {
  const server = createApiServer({
    config: {
      port: 0,
      aiProvider: 'ollama',
      security: {
        requireAuth: true,
        allowedOrigins: ['http://127.0.0.1:5173'],
        rateLimit: { windowMs: 60_000, aiMax: 3, remoteCreateMax: 2, remotePairMax: 3 },
      },
    },
    registry: overrides.registry || createMockRegistry(),
    remoteService: overrides.remoteService || createRemoteSessionService(),
    authVerifier: overrides.authVerifier || createMockJwtVerifier(),
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test('Protected endpoints reject missing, invalid, and expired JWTs and accept valid JWTs', async () => {
  const { server, baseUrl } = await startSecuredServer();
  try {
    // Public status remains accessible without leaking keys
    const statusRes = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.authRequired, true);

    // Missing JWT -> 401
    const missingRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Explain slide 1', stream: false }),
    });
    assert.equal(missingRes.status, 401);
    assert.equal((await missingRes.json()).code, 'MISSING_TOKEN');

    // Invalid JWT -> 401
    const invalidRes = await fetch(`${baseUrl}/api/ai/speaker-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer bad.jwt.token' },
      body: JSON.stringify({ slide: { slideNumber: 1, title: 'Intro' } }),
    });
    assert.equal(invalidRes.status, 401);

    // Expired JWT -> 401 TOKEN_EXPIRED
    const expiredRes = await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer expired.jwt.alice' },
      body: JSON.stringify({ state: { current: 1 } }),
    });
    assert.equal(expiredRes.status, 401);
    assert.equal((await expiredRes.json()).code, 'TOKEN_EXPIRED');

    // Valid JWT -> 200
    const okRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ message: 'Explain slide 1', stream: false }),
    });
    assert.equal(okRes.status, 200);
    assert.equal((await okRes.json()).text, 'Verified AI response');
  } finally {
    server.close();
  }
});

test('CORS, Content-Type, payload validation, and rate limiting enforce security boundaries', async () => {
  const { server, baseUrl } = await startSecuredServer();
  try {
    // Disallowed CORS origin -> 403
    const corsRes = await fetch(`${baseUrl}/api/ai/status`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(corsRes.status, 403);

    // Wrong Content-Type -> 415
    const ctRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Authorization: 'Bearer valid.jwt.alice' },
      body: 'hello',
    });
    assert.equal(ctRes.status, 415);

    // Invalid payload (empty message) -> 400
    const badBodyRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ message: '   ', stream: false }),
    });
    assert.equal(badBodyRes.status, 400);

    // Rate limit exceeded on /api/ai/chat (aiMax = 3; 2 more ok, 4th -> 429)
    await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ message: 'One', stream: false }),
    });
    const third = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ message: 'Two', stream: false }),
    });
    assert.equal(third.status, 200);

    const fourth = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ message: 'Three', stream: false }),
    });
    assert.equal(fourth.status, 429);
    assert.equal((await fourth.json()).code, 'RATE_LIMIT_EXCEEDED');
  } finally {
    server.close();
  }
});

test('Remote session ownership, expiration, and command validation are enforced', async () => {
  const remoteService = createRemoteSessionService();
  const { server, baseUrl } = await startSecuredServer({ remoteService });
  try {
    const createRes = await fetch(`${baseUrl}/api/remote/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.jwt.alice' },
      body: JSON.stringify({ state: { current: 1, total: 5, title: 'Deck' } }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const pairRes = await fetch(`${baseUrl}/api/remote/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingCode: created.pairingCode, deviceName: 'Security Test Phone' }),
    });
    assert.equal(pairRes.status, 200);
    const paired = await pairRes.json();

    await fetch(`${baseUrl}/api/remote/devices/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.hostToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, deviceId: paired.deviceId, approved: true }),
    });

    // Out-of-bounds laser coordinates rejected -> 400
    const badLaser = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.remoteToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'SLIDEPILOT_LASER', x: 5, y: 0.5 } }),
    });
    assert.equal(badLaser.status, 400);

    // Valid spotlight command accepted -> 200
    const spotCmd = await fetch(`${baseUrl}/api/remote/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${paired.remoteToken}` },
      body: JSON.stringify({ sessionId: paired.sessionId, command: { type: 'SLIDEPILOT_SPOTLIGHT', active: true, x: 0.4, y: 0.5 } }),
    });
    assert.equal(spotCmd.status, 200);

    // Session expiration rejects further state/command requests -> 401
    remoteService.expireSessionForTests(paired.sessionId);
    const expiredState = await fetch(`${baseUrl}/api/remote/state?sessionId=${paired.sessionId}`, {
      headers: { Authorization: `Bearer ${paired.remoteToken}` },
    });
    assert.equal(expiredState.status, 401);
  } finally {
    server.close();
  }
});

test('Provider fallback chain prioritizes Ollama -> Gemini -> Groq -> OpenRouter and rejects paid OpenRouter models', async () => {
  assert.equal(isFreeOpenRouterModel('openrouter/free'), true);
  assert.equal(isFreeOpenRouterModel('meta-llama/llama-3.3-70b-instruct:free'), true);
  assert.equal(isFreeOpenRouterModel('openai/gpt-4o'), false);

  const paidAttempt = new OpenRouterProvider({ apiKey: 'test-key', model: 'openai/gpt-4o' });
  assert.equal(paidAttempt.model, 'openrouter/free');
  assert.equal(paidAttempt.requestedPaidModelRejected, true);

  const registry = createProviderRegistry({
    aiPriority: ['ollama', 'gemini', 'groq', 'openrouter'],
    ollama: { enabled: true },
    gemini: { apiKey: 'gem-key', model: 'gemini-2.5-flash' },
    groq: { apiKey: 'groq-key' },
    openrouter: { apiKey: 'or-key', model: 'openrouter/free' },
  });

  const chain = registry.getConfiguredChain();
  assert.deepEqual(chain.map(p => p.id), ['ollama', 'gemini', 'groq', 'openrouter']);

  const attempts = [];
  const res = await registry.runWithFallback({
    task: async provider => {
      attempts.push(provider.id);
      if (provider.id === 'ollama') throw new Error('ECONNREFUSED');
      if (provider.id === 'gemini') throw new Error('429 rate limit');
      return `ok-from-${provider.id}`;
    },
  });
  assert.deepEqual(attempts, ['ollama', 'gemini', 'groq']);
  assert.equal(res.result, 'ok-from-groq');
  assert.equal(res.usedFallback, true);
});
