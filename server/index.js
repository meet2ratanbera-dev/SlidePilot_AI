import { createServer } from 'node:http';
import { getServerConfig } from './config.js';
import { createProviderRegistry } from './providers/provider-registry.js';
import {
  buildCopilotPrompt,
  buildCopilotSystemInstruction,
  classifyVoiceIntent,
  generateAnalyticsRecommendations,
  generateSpeakerNotes,
} from './services/ai-copilot-service.js';
import { createRemoteSessionService } from './services/remote-session-service.js';

export function createApiServer({ config = getServerConfig(), registry = createProviderRegistry(config), remoteService = createRemoteSessionService() } = {}) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'slidepilot-api', ai: registry.getStatus() });
      }

      if (req.method === 'GET' && url.pathname === '/api/ai/status') {
        return sendJson(res, 200, registry.getStatus());
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
        const body = await readJsonBody(req);
        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, {
            error: 'AI provider is not configured. Add GEMINI_API_KEY in your .env file and restart the server.',
            code: 'AI_NOT_CONFIGURED',
          });
        }

        const systemInstruction = buildCopilotSystemInstruction(body.context);
        const prompt = buildCopilotPrompt({
          message: body.message,
          mode: body.mode,
          context: body.context,
          history: body.history,
        });

        if (body.stream !== false) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          try {
            for await (const chunk of provider.streamText({
              prompt,
              systemInstruction,
              imageBase64: body.imageBase64,
              imageMimeType: body.imageMimeType,
            })) {
              res.write(`data: ${JSON.stringify({ delta: chunk })}\n\n`);
            }
            res.write(`data: ${JSON.stringify({ done: true, provider: provider.id, model: provider.model })}\n\n`);
          } catch (err) {
            res.write(`data: ${JSON.stringify({ error: err.message || 'Streaming failed' })}\n\n`);
          }
          res.end();
          return;
        }

        const text = await provider.generateText({
          prompt,
          systemInstruction,
          imageBase64: body.imageBase64,
          imageMimeType: body.imageMimeType,
        });
        return sendJson(res, 200, { text, provider: provider.id, model: provider.model });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/speaker-notes') {
        const body = await readJsonBody(req);
        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, {
            error: 'GEMINI_API_KEY is not configured on the server.',
            code: 'AI_NOT_CONFIGURED',
          });
        }
        const notes = await generateSpeakerNotes(provider, body);
        return sendJson(res, 200, { notes, provider: provider.id, model: provider.model });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/intent') {
        const body = await readJsonBody(req);
        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, { error: 'AI intent service not configured.', code: 'AI_NOT_CONFIGURED' });
        }
        const result = await classifyVoiceIntent(provider, body);
        return sendJson(res, 200, { match: result });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/analytics-report') {
        const body = await readJsonBody(req);
        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, { error: 'AI recommendations require GEMINI_API_KEY.', code: 'AI_NOT_CONFIGURED' });
        }
        const recommendations = await generateAnalyticsRecommendations(provider, body.report || {});
        return sendJson(res, 200, { recommendations });
      }

      // --- Mobile Remote Controller Session Endpoints ---
      if (req.method === 'POST' && url.pathname === '/api/remote/sessions') {
        const body = await readJsonBody(req);
        const session = remoteService.createSession(body.state || {});
        return sendJson(res, 201, session);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/pair') {
        const body = await readJsonBody(req);
        const paired = remoteService.pairWithCode(body.pairingCode);
        if (!paired) return sendJson(res, 404, { error: 'Invalid or expired pairing code.' });
        return sendJson(res, 200, paired);
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/events') {
        const sessionId = url.searchParams.get('sessionId');
        const token = url.searchParams.get('token');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        const ok = remoteService.registerHostListener(sessionId, token, res);
        if (!ok) {
          res.write(`data: ${JSON.stringify({ type: 'error', error: 'Unauthorized session' })}\n\n`);
          res.end();
          return;
        }
        res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/state') {
        const body = await readJsonBody(req);
        const token = readBearer(req);
        const state = remoteService.updateHostState(body.sessionId, token, body.state || {});
        if (!state) return sendJson(res, 401, { error: 'Unauthorized session state update.' });
        return sendJson(res, 200, { state });
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/state') {
        const sessionId = url.searchParams.get('sessionId');
        const token = readBearer(req);
        const state = remoteService.getSessionState(sessionId, token);
        if (!state) return sendJson(res, 401, { error: 'Unauthorized or expired session.' });
        return sendJson(res, 200, { state });
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/command') {
        const body = await readJsonBody(req);
        const token = readBearer(req);
        const result = remoteService.dispatchRemoteCommand(body.sessionId, token, body.command);
        if (!result.ok) return sendJson(res, result.status, { error: result.error });
        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: 'Endpoint not found.' });
    } catch (error) {
      return sendJson(res, 500, { error: error?.message || 'Internal server error' });
    }
  });

  return server;
}

function readBearer(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 8 * 1024 * 1024) throw new Error('Payload too large.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

// Start server directly when run as CLI entrypoint
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  const config = getServerConfig();
  const server = createApiServer({ config });
  server.listen(config.port, '127.0.0.1', () => {
    console.log(`[SlidePilot API] Listening on http://127.0.0.1:${config.port} (provider: ${config.aiProvider})`);
  });
}
