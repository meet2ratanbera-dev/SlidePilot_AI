import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, normalize, resolve } from 'node:path';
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
import { attachRemoteWebSocketServer } from './ws/remote-ws.js';
import { getLocalNetworkAddresses, isAllowedSlidePilotOrigin } from './utils/network.js';
import { authenticateApiRequest, createSupabaseJwtVerifier, isLoopbackAddress, readBearerToken } from './middleware/auth.js';
import { getFallbackRemoteHtml } from './remote-fallback-html.js';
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

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

export function createApiServer({
  config = getServerConfig(),
  registry = createProviderRegistry(config),
  remoteService = createRemoteSessionService(),
  authVerifier = undefined,
  rateLimiter = createRateLimiter({ defaultWindowMs: config?.security?.rateLimit?.windowMs || 60_000 }),
  networkProvider = getLocalNetworkAddresses,
} = {}) {
  const securityCfg = config.security || {};
  const resolvedVerifier =
    authVerifier !== undefined
      ? authVerifier
      : config.supabase?.configured
        ? createSupabaseJwtVerifier({ url: config.supabase.url, anonKey: config.supabase.anonKey })
        : null;
  const requireAuth = Boolean(securityCfg.requireAuth);
  const allowedOrigins = securityCfg.allowedOrigins || [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
    'http://127.0.0.1:8787',
    'http://localhost:8787',
  ];
  const rateLimits = securityCfg.rateLimit || {
    windowMs: 60_000,
    aiMax: 40,
    remoteCreateMax: 12,
    remotePairMax: 15,
    remotePairFailMax: 8,
  };

  const rootDir = resolve(import.meta.dirname, '..');
  const distDir = resolve(rootDir, 'dist');

  function clientIp(req) {
    return req.socket?.remoteAddress || 'unknown';
  }

  function clientKey(req, user) {
    const ip = clientIp(req);
    return user?.id ? `${user.id}:${ip}` : ip;
  }

  function enforceRateLimit(req, res, bucket, max, user = null) {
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

  async function requireRemoteHostAccess(req, res) {
    if (requireAuth) {
      return requireProtectedUser(req, res);
    }
    const token = readBearerToken(req);
    if (token && resolvedVerifier) {
      const verified = await resolvedVerifier(token);
      if (!verified?.ok) {
        sendJson(res, verified.status, { error: verified.error, code: verified.code });
        return null;
      }
      return { ok: true, mode: 'cloud', user: verified.user, token };
    }
    return {
      ok: true,
      mode: 'relay',
      user: { id: null, email: '', role: 'remote-host' },
    };
  }

  function serveRemoteStaticAsset(req, res, pathname) {
    // Only expose remote.html, logo, and built /assets/* needed by the mobile remote UI
    let relPath = null;
    if (pathname === '/remote' || pathname === '/remote/' || pathname === '/remote.html') {
      relPath = 'remote.html';
    } else if (pathname === '/slidepilotai-logo.svg') {
      relPath = 'slidepilotai-logo.svg';
    } else if (pathname.startsWith('/assets/')) {
      relPath = pathname.slice(1);
    }
    if (!relPath) return false;

    const cleanRel = normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    const distFile = resolve(distDir, cleanRel);
    if (distFile.startsWith(distDir) && existsSync(distFile)) {
      const ext = extname(distFile).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(readFileSync(distFile));
      return true;
    }

    if (relPath === 'slidepilotai-logo.svg') {
      const rootLogo = resolve(rootDir, 'slidepilotai-logo.svg');
      if (existsSync(rootLogo)) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        res.end(readFileSync(rootLogo));
        return true;
      }
    }

    if (relPath === 'remote.html') {
      const rawHost = String(req.headers.host || '127.0.0.1:8787').split(':')[0];
      const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
      const isPrivateOrLocalHost =
        rawHost === '127.0.0.1' ||
        rawHost === 'localhost' ||
        rawHost.startsWith('192.168.') ||
        rawHost.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(rawHost);

      // In local dev when dist/ isn't built, redirect to Vite dev server; on public/cloud hosts, serve standalone fallback UI.
      if (forwardedProto !== 'https' && !process.env.RENDER && (isPrivateOrLocalHost || isLoopbackAddress(req.socket?.remoteAddress))) {
        const vitePort = config.vitePort || 5173;
        res.writeHead(302, { Location: `http://${rawHost}:${vitePort}/remote.html` });
        res.end();
        return true;
      }

      res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
      res.end(getFallbackRemoteHtml());
      return true;
    }

    return false;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    try {
      const net = networkProvider();
      const cors = applyCorsAndCheckOrigin(req, res, allowedOrigins, net.lanIps || []);
      if (!cors.ok) {
        return sendJson(res, cors.status, { error: cors.error, code: cors.code });
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // Remote static routes on API port (:8787/remote)
      if (req.method === 'GET' && serveRemoteStaticAsset(req, res, url.pathname)) {
        return;
      }

      if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '')) {
        const accept = String(req.headers.accept || '');
        if (accept.includes('text/html')) {
          const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SlidePilot AI v3.0 — Backend Relay</title>
    <link rel="icon" type="image/svg+xml" href="/slidepilotai-logo.svg" />
    <style>
      body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#070b18;color:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:20px}
      .card{max-width:520px;width:100%;background:#11182c;border:1px solid rgba(148,163,184,.25);border-radius:18px;padding:24px;display:grid;gap:14px}
      .badge{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(34,197,94,.16);color:#86efac}
      p{margin:0;color:#cbd5e1;font-size:14px;line-height:1.5}
      .links{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}
      a{display:inline-flex;align-items:center;padding:10px 14px;border-radius:10px;text-decoration:none;font-weight:600;font-size:13px;background:#18223d;color:#f8fafc;border:1px solid rgba(148,163,184,.25)}
      a.primary{background:#7c83ff;border-color:#7c83ff;color:#fff}
      code{background:#18223d;padding:2px 6px;border-radius:6px;font-size:12px}
    </style>
  </head>
  <body>
    <main class="card">
      <span class="badge">● Backend Online</span>
      <h1 style="margin:0;font-size:20px;">SlidePilot AI v3.0 — Remote &amp; AI Backend</h1>
      <p>The Node.js API and WebSocket relay (<code>/ws/remote</code>) is running. Open your SlidePilot frontend (Vercel or localhost) and click <strong>Connect Smartphone → Internet Mode (HTTPS)</strong> using this origin.</p>
      <div class="links">
        <a class="primary" href="/remote">Open Smartphone Remote</a>
        <a href="/api/health">API Health JSON</a>
      </div>
    </main>
  </body>
</html>`;
          res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
          res.end(req.method === 'HEAD' ? undefined : html);
          return;
        }
        return sendJson(res, 200, {
          ok: true,
          service: 'slidepilot-api',
          version: '3.0.0',
          endpoints: {
            health: '/api/health',
            remote: '/remote',
            ws: '/ws/remote',
          },
        }, req.method === 'HEAD');
      }

      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }

      if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'slidepilot-api',
          version: '3.0.0',
          authRequired: requireAuth,
          remoteLanEnabled: config.remoteLan?.enabled !== false,
          ai: registry.getStatus(),
        }, req.method === 'HEAD');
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

      // --- Protected AI Endpoints (Host/Authenticated only) ---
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
                responseLanguage: body.responseLanguage,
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
                responseLanguage: body.responseLanguage,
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

        const provider = registry.getProvider(body.provider);
        if (!provider.isConfigured()) {
          return sendJson(res, 503, { error: 'AI provider is not configured.', code: 'AI_NOT_CONFIGURED' });
        }
        const systemInstruction = buildCopilotSystemInstruction(body.context, {
          style: body.style,
          visionAttached: Boolean(requireVision && provider.supportsVision),
          responseLanguage: body.responseLanguage,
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

      // --- Smartphone Remote Control Endpoints ---
      if (req.method === 'GET' && url.pathname === '/api/remote/network') {
        const auth = await requireRemoteHostAccess(req, res);
        if (!auth) return;
        const apiPort = server.address()?.port || config.port || 8787;
        const vitePort = config.vitePort || 5173;
        const primaryIp = net.primaryLanIp;
        return sendJson(res, 200, {
          remoteLanEnabled: config.remoteLan?.enabled !== false,
          primaryLanIp: primaryIp,
          lanIps: net.lanIps,
          apiPort,
          vitePort,
          publicRemoteUrl: config.remoteLan?.publicRemoteUrl || '',
          localUrls: net.lanIps.map(ip => ({
            ip,
            devUrl: `http://${ip}:${vitePort}/remote`,
            apiUrl: `http://${ip}:${apiPort}/remote`,
          })),
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/sessions') {
        const auth = await requireRemoteHostAccess(req, res);
        if (!auth) return;
        if (!enforceRateLimit(req, res, 'remote-create', rateLimits.remoteCreateMax, auth.user)) return;

        const body = await readValidatedJsonBody(req, { maxBytes: 256 * 1024 });
        const session = remoteService.createSession(body.state || {}, {
          hostUserId: auth.user.id,
          requireApproval: body.requireApproval !== false,
        });
        return sendJson(res, 201, session);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/code') {
        const body = await readValidatedJsonBody(req, { maxBytes: 16 * 1024 });
        const token = readBearerToken(req);
        const regen = remoteService.regeneratePairingCode(body.sessionId, token);
        if (!regen) return sendJson(res, 401, { error: 'Unauthorized host session.' });
        return sendJson(res, 200, regen);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/pair') {
        if (!enforceRateLimit(req, res, 'remote-pair', rateLimits.remotePairMax)) return;
        const body = validateRemotePairBody(await readValidatedJsonBody(req, { maxBytes: 16 * 1024 }));
        const paired = remoteService.pairWithCode(body.pairingCode, {
          deviceName: body.deviceName,
          userAgent: req.headers['user-agent'] || '',
        });
        if (!paired.ok) {
          // Enforce stricter rate limit on incorrect/expired pairing attempts
          const failCheck = rateLimiter.check({
            bucket: 'remote-pair-fail',
            key: clientIp(req),
            max: rateLimits.remotePairFailMax || 8,
            windowMs: rateLimits.windowMs,
          });
          if (!failCheck.allowed) {
            res.setHeader('Retry-After', String(failCheck.resetAfterSec));
            return sendJson(res, 429, {
              error: 'Too many invalid pairing attempts. Wait before trying again.',
              code: 'RATE_LIMIT_EXCEEDED',
              retryAfterSec: failCheck.resetAfterSec,
            });
          }
          return sendJson(res, paired.status, { error: paired.error, code: paired.code });
        }
        return sendJson(res, 200, paired);
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/devices') {
        const sessionId = url.searchParams.get('sessionId');
        const token = readBearerToken(req);
        const info = remoteService.listDevices(sessionId, token);
        if (!info) return sendJson(res, 401, { error: 'Unauthorized host session.' });
        return sendJson(res, 200, info);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/devices/approve') {
        const body = await readValidatedJsonBody(req, { maxBytes: 16 * 1024 });
        const token = readBearerToken(req);
        const resDevice = remoteService.approveDevice(body.sessionId, token, body.deviceId, body.approved !== false);
        if (!resDevice) return sendJson(res, 401, { error: 'Unauthorized host session or unknown device.' });
        return sendJson(res, 200, resDevice);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/devices/disconnect') {
        const body = await readValidatedJsonBody(req, { maxBytes: 16 * 1024 });
        const token = readBearerToken(req);
        const ok = body.all
          ? remoteService.disconnectAllDevices(body.sessionId, token)
          : remoteService.disconnectDevice(body.sessionId, token, body.deviceId);
        if (!ok) return sendJson(res, 401, { error: 'Unauthorized host session or unknown device.' });
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/toggle') {
        const body = await readValidatedJsonBody(req, { maxBytes: 16 * 1024 });
        const token = readBearerToken(req);
        const resToggle = remoteService.setRemoteEnabled(body.sessionId, token, body.enabled);
        if (!resToggle) return sendJson(res, 401, { error: 'Unauthorized host session.' });
        return sendJson(res, 200, resToggle);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/end') {
        const body = await readValidatedJsonBody(req, { maxBytes: 16 * 1024 });
        const token = readBearerToken(req);
        const ok = remoteService.endSession(body.sessionId, token);
        if (!ok) return sendJson(res, 401, { error: 'Unauthorized host session.' });
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/events') {
        const sessionId = url.searchParams.get('sessionId');
        const token = readBearerToken(req) || url.searchParams.get('token') || '';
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
        const body = await readValidatedJsonBody(req, { maxBytes: 512 * 1024 });
        const token = readBearerToken(req);
        const state = remoteService.updateHostState(body.sessionId, token, body.state || {});
        if (!state) return sendJson(res, 401, { error: 'Unauthorized session state update.' });
        return sendJson(res, 200, { state });
      }

      if (req.method === 'GET' && url.pathname === '/api/remote/state') {
        const sessionId = url.searchParams.get('sessionId');
        const token = readBearerToken(req);
        const result = remoteService.getSessionState(sessionId, token);
        if (!result) return sendJson(res, 401, { error: 'Unauthorized or expired session.' });
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && url.pathname === '/api/remote/command') {
        const body = await readValidatedJsonBody(req, { maxBytes: 32 * 1024 });
        const token = readBearerToken(req);
        const result = remoteService.dispatchRemoteCommand(body.sessionId, token, body.command, {
          commandId: body.commandId || null,
        });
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

  attachRemoteWebSocketServer(server, {
    remoteService,
    isOriginAllowed: (origin, req) => {
      const host = req?.headers?.host || '';
      if (host && (origin === `http://${host}` || origin === `https://${host}`)) {
        return true;
      }
      const net = networkProvider();
      return isAllowedSlidePilotOrigin(origin, { allowedOrigins, lanIps: net.lanIps || [] });
    },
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

function sendJson(res, status, payload, headOnly = false) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(headOnly ? undefined : JSON.stringify(payload));
}

// Start server directly when run as CLI entrypoint
const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  const config = getServerConfig();
  const server = createApiServer({ config });
  const listenHost = config.host || '0.0.0.0';
  server.listen(config.port, listenHost, () => {
    const net = getLocalNetworkAddresses();
    const lanMsg = net.primaryLanIp ? ` | LAN: http://${net.primaryLanIp}:${config.port}/remote` : '';
    console.log(
      `[SlidePilot API v3.0] Listening on http://${listenHost}:${config.port}${lanMsg} (priority: ${config.aiPriority.join(' -> ')}, auth: ${config.security.requireAuth ? 'jwt' : 'local-loopback'})`
    );
  });
}
