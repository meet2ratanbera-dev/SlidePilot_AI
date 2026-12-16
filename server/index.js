import { createServer } from 'node:http';
import { getServerConfig } from './config.js';
import { createProviderRegistry } from './providers/provider-registry.js';
import {
  buildCopilotPrompt,
  buildCopilotSystemInstruction,
  classifyVoiceIntent,
  generateAnalyticsRecommendations,
  generateRehearsalFeedback,
  generateSpeakerNotes,
} from './services/ai-copilot-service.js';
import { createRemoteSessionService } from './services/remote-session-service.js';
import { authenticateApiRequest, createSupabaseJwtVerifier, readBearerToken } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rate-limit.js';
import {
  applyCorsAndCheckOrigin,
  readValidatedJsonBody,
  sanitizeErrorMessage,
  validateAiChatBody,
  validateIntentBody,
  validateJsonContentType,
  validateRehearsalFeedbackBody,
  validateRemotePairBody,
  validateSpeakerNotesBody,
} from './middleware/validation.js';

export function createApiServer({
  config = getServerConfig(),
  registry = createProviderRegistry(config),
  remoteService = createRemoteSessionService(),
  authVerifier = undefined,
  rateLimiter = createRateLimiter({ defaultWindowMs: config?.security?.rateLimit?.windowMs || 60_000 }),
} = {}) {
  const securityCfg = config.security || {};
  const resolvedVerifier =
    authVerifier !== undefined
      ? authVerifier
      : config.supabase?.configured
        ? createSupabaseJwtVerifier({ url: config.supabase.url, anonKey: config.supabase.anonKey })
        : null;
  const requireAuth = Boolean(securityCfg.requireAuth || resolvedVerifier);
  const allowedOrigins = securityCfg.allowedOrigins || [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
  ];
  const rateLimits = securityCfg.rateLimit || {
    windowMs: 60_000,
    aiMax: 40,
    remoteCreateMax: 12,
    remotePairMax: 15,
  };

  function clientKey(req, user) {
    const ip = req.socket?.remoteAddress || 'unknown';
    return user?.id ? `${user.id}:${ip}` : ip;
  }

  function enforceRateLimit(req, res, bucket, max, user) {
    const check = rateLimiter.check({
      bucket,
      key: clientKey(req, user),
      max,
      windowMs: rateLimits.windowMs,
    });
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.resetAfterSec));
      sendJson(res, 429, {
        error: 'Rate limit exceeded. Please slow down and try again shortly.',
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSec: check.resetAfterSec,
      });
      return false;
    }
    return true;
  }

  async function requireProtectedUser(req, res) {
    const auth = await authenticateApiRequest(req, {
      verifier: resolvedVerifier,
      requireAuth,
      allowLocalLoopback: securityCfg.allowLocalLoopbackWithoutSupabase !== false,
    });
    if (!auth.ok) {
      sendJson(res, auth.status, { error: auth.error, code: auth.code });
      return null;
    }
    return auth;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    try {
      const cors = applyCorsAndCheckOrigin(req, res, allowedOrigins);
      if (!cors.ok) {
        return sendJson(res, cors.status, { error: cors.error, code: cors.code });
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'slidepilot-api',
          version: '3.0.0',
          authRequired: requireAuth,
          ai: registry.getStatus(),
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/ai/status') {
        return sendJson(res, 200, {
          ...registry.getStatus(),
          authRequired: requireAuth,
        });
      }

      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        const ctCheck = validateJsonContentType(req);
        if (!ctCheck.ok) {
          return sendJson(res, ctCheck.status, { error: ctCheck.error, code: ctCheck.code });
        }
      }

      // --- Protected AI Endpoints ---
      if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'ai', rateLimits.aiMax, auth.user)) return;

        const rawBody = await readValidatedJsonBody(req, { maxBytes: 4 * 1024 * 1024 });
        const body = validateAiChatBody(rawBody);
        const requireVision = Boolean(body.imageBase64 && body.imageMimeType);

        if (typeof registry.getConfiguredChain === 'function') {
          const chain = registry.getConfiguredChain(body.provider, body.providerPriority, requireVision);
          if (!chain.length) {
            return sendJson(res, 503, {
              error: 'No free AI provider is configured. Enable Ollama or add a free Gemini/Groq/OpenRouter key in .env.',
              code: 'AI_NOT_CONFIGURED',
            });
          }

          if (body.stream !== false) {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              Connection: 'keep-alive',
            });

            let succeeded = false;
            const errors = [];
            for (let i = 0; i < chain.length; i++) {
              const provider = chain[i];
              const canSendImage = Boolean(requireVision && provider.supportsVision);
              const systemInstruction = buildCopilotSystemInstruction(body.context, {
                style: body.style,
                visionAttached: canSendImage,
              });
              const prompt = buildCopilotPrompt({
                message: body.message,
                mode: body.mode,
                context: body.context,
                history: body.history,
              });

              let emittedAnyChunk = false;
              try {
                for await (const chunk of provider.streamText({
                  prompt,
                  systemInstruction,
                  imageBase64: canSendImage ? body.imageBase64 : undefined,
                  imageMimeType: canSendImage ? body.imageMimeType : undefined,
                })) {
                  emittedAnyChunk = true;
                  res.write(`data: ${JSON.stringify({ delta: chunk })}\n\n`);
                }
                res.write(
                  `data: ${JSON.stringify({
                    done: true,
                    provider: provider.id,
                    model: provider.model,
                    usedFallback: i > 0,
                    visionUsed: canSendImage,
                  })}\n\n`
                );
                succeeded = true;
                break;
              } catch (err) {
                errors.push(`${provider.id}: ${sanitizeErrorMessage(err)}`);
                if (emittedAnyChunk) break;
              }
            }

            if (!succeeded) {
              res.write(`data: ${JSON.stringify({ error: errors.join('; ') || 'AI streaming failed' })}\n\n`);
            }
            res.end();
            return;
          }

          const { result, provider, usedFallback, visionUsed } = await registry.runWithFallback({
            preferredId: body.provider,
            providerPriority: body.providerPriority,
            requireVision,
            task: async prov => {
              const canSendImage = Boolean(requireVision && prov.supportsVision);
              const systemInstruction = buildCopilotSystemInstruction(body.context, {
                style: body.style,
                visionAttached: canSendImage,
              });
              const prompt = buildCopilotPrompt({
                message: body.message,
                mode: body.mode,
                context: body.context,
                history: body.history,
              });
              return prov.generateText({
                prompt,
                systemInstruction,
                imageBase64: canSendImage ? body.imageBase64 : undefined,
                imageMimeType: canSendImage ? body.imageMimeType : undefined,
              });
            },
          });
          return sendJson(res, 200, {
            text: result,
            provider: provider.id,
            model: provider.model,
            usedFallback,
            visionUsed,
          });
        }

        // Backward-compatible path for lightweight mock registries in tests
        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, {
            error: 'AI provider is not configured.',
            code: 'AI_NOT_CONFIGURED',
          });
        }
        const systemInstruction = buildCopilotSystemInstruction(body.context, {
          style: body.style,
          visionAttached: Boolean(requireVision && provider.supportsVision),
        });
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
            res.write(`data: ${JSON.stringify({ error: sanitizeErrorMessage(err) })}\n\n`);
          }
          res.end();
          return;
        }
        const text = await provider.generateText({ prompt, systemInstruction });
        return sendJson(res, 200, { text, provider: provider.id, model: provider.model });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/speaker-notes') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'ai', rateLimits.aiMax, auth.user)) return;

        const body = validateSpeakerNotesBody(await readValidatedJsonBody(req, { maxBytes: 512 * 1024 }));
        const { result, provider, usedFallback } = await runProviderTask(registry, {
          preferredId: body.provider,
          providerPriority: body.providerPriority,
          task: prov => generateSpeakerNotes(prov, body),
        });
        return sendJson(res, 200, { notes: result, provider: provider.id, model: provider.model, usedFallback });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/intent') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'ai', rateLimits.aiMax, auth.user)) return;

        const body = validateIntentBody(await readValidatedJsonBody(req, { maxBytes: 64 * 1024 }));
        const { result } = await runProviderTask(registry, {
          preferredId: body.provider,
          providerPriority: body.providerPriority,
          task: prov => classifyVoiceIntent(prov, body),
        });
        return sendJson(res, 200, { match: result });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/analytics-report') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'ai', rateLimits.aiMax, auth.user)) return;

        const body = await readValidatedJsonBody(req, { maxBytes: 256 * 1024 });
        const { result } = await runProviderTask(registry, {
          preferredId: body.provider,
          providerPriority: body.providerPriority,
          task: prov => generateAnalyticsRecommendations(prov, body.report || {}),
        });
        return sendJson(res, 200, { recommendations: result });
      }

      if (req.method === 'POST' && url.pathname === '/api/ai/rehearsal-feedback') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'ai', rateLimits.aiMax, auth.user)) return;

        const body = validateRehearsalFeedbackBody(await readValidatedJsonBody(req, { maxBytes: 512 * 1024 }));
        const { result, provider } = await runProviderTask(registry, {
          preferredId: body.provider,
          providerPriority: body.providerPriority,
          task: prov => generateRehearsalFeedback(prov, body),
        });
        return sendJson(res, 200, { suggestions: result, provider: provider.id, model: provider.model });
      }

      // --- Mobile Remote Controller Session Endpoints ---
      if (req.method === 'POST' && url.pathname === '/api/remote/sessions') {
        const auth = await requireProtectedUser(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'remote-create', rateLimits.remoteCreateMax, auth.user)) return;

        const body = await readValidatedJsonBody(req, { maxBytes: 64 * 1024 });
        const session = remoteService.createSession(body.state || {}, { hostUserId: auth.user.id });
        return sendJson(res, 201, session);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/pair') {
        if (!enforceRateLimit(req, res, 'remote-pair', rateLimits.remotePairMax)) return;
        const body = validateRemotePairBody(await readValidatedJsonBody(req, { maxBytes: 16 * 1024 }));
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
        const body = await readValidatedJsonBody(req, { maxBytes: 32 * 1024 });
        const token = readBearerToken(req);
        const state = remoteService.updateHostState(body.sessionId, token, body.state || {});
        if (!state) return sendJson(res, 401, { error: 'Unauthorized session state update.' });
        return sendJson(res, 200, { state });
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/state') {
        const sessionId = url.searchParams.get('sessionId');
        const token = readBearerToken(req);
        const state = remoteService.getSessionState(sessionId, token);
        if (!state) return sendJson(res, 401, { error: 'Unauthorized or expired session.' });
        return sendJson(res, 200, { state });
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/command') {
        const body = await readValidatedJsonBody(req, { maxBytes: 32 * 1024 });
        const token = readBearerToken(req);
        const result = remoteService.dispatchRemoteCommand(body.sessionId, token, body.command);
        if (!result.ok) return sendJson(res, result.status, { error: result.error });
        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: 'Endpoint not found.' });
    } catch (error) {
      const status = error?.statusCode || 500;
      return sendJson(res, status, {
        error: sanitizeErrorMessage(error),
        ...(error?.code ? { code: error.code } : {}),
      });
    }
  });

  return server;
}

async function runProviderTask(registry, { preferredId, providerPriority, task }) {
  if (typeof registry.runWithFallback === 'function') {
    return registry.runWithFallback({ preferredId, providerPriority, task });
  }
  const provider = registry.getProvider(preferredId, providerPriority);
  if (!provider.isConfigured()) {
    const err = new Error('AI provider is not configured.');
    err.statusCode = 503;
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  const result = await task(provider);
  return { result, provider, usedFallback: false };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

// Start server directly when run as CLI entrypoint
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  const config = getServerConfig();
  const server = createApiServer({ config });
  server.listen(config.port, config.host || '127.0.0.1', () => {
    console.log(
      `[SlidePilot API v3.0] Listening on http://${config.host || '127.0.0.1'}:${config.port} (priority: ${config.aiPriority.join(' -> ')}, auth: ${config.security.requireAuth ? 'jwt' : 'local-loopback'})`
    );
  });
}
