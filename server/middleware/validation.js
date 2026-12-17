import { isAllowedSlidePilotOrigin } from '../utils/network.js';

const ALLOWED_PROVIDERS = new Set(['ollama', 'gemini', 'groq', 'openrouter']);
const ALLOWED_NOTE_STYLES = new Set([
  'short',
  'detailed',
  'simple',
  'technical',
  'examples',
  'questions',
  'transitions',
]);

export function applyCorsAndCheckOrigin(req, res, allowedOrigins = [], lanIps = []) {
  const origin = req.headers?.origin;
  if (!origin) return { ok: true };

  const host = req.headers?.host || '';
  const isSameHostOrigin = Boolean(
    host && (origin === `http://${host}` || origin === `https://${host}`)
  );
  const isAllowed =
    isSameHostOrigin ||
    isAllowedSlidePilotOrigin(origin, { allowedOrigins, lanIps });

  if (!isAllowed) {
    return { ok: false, status: 403, code: 'CORS_FORBIDDEN', error: 'Cross-origin request blocked by CORS policy.' };
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '600');
  return { ok: true };
}

export function validateJsonContentType(req) {
  const ct = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return {
      ok: false,
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      error: 'Content-Type must be application/json.',
    };
  }
  return { ok: true };
}

export async function readValidatedJsonBody(req, { maxBytes = 4 * 1024 * 1024 } = {}) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload exceeds allowed size limit.');
      err.statusCode = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const err = new Error('Request JSON body must be an object.');
      err.statusCode = 400;
      err.code = 'INVALID_JSON';
      throw err;
    }
    return parsed;
  } catch (err) {
    if (err.statusCode) throw err;
    const parseErr = new Error('Malformed JSON request body.');
    parseErr.statusCode = 400;
    parseErr.code = 'INVALID_JSON';
    throw parseErr;
  }
}

export function sanitizeProviderChoice(provider) {
  if (!provider || provider === 'auto') return undefined;
  const clean = String(provider).trim().toLowerCase();
  if (!ALLOWED_PROVIDERS.has(clean)) {
    throw createValidationError(`Unsupported AI provider "${clean}".`);
  }
  return clean;
}

export function sanitizeProviderPriority(priority) {
  if (!Array.isArray(priority)) return undefined;
  const cleaned = priority
    .map(p => String(p || '').trim().toLowerCase())
    .filter(p => ALLOWED_PROVIDERS.has(p));
  return cleaned.length ? cleaned : undefined;
}

export function validateAiChatBody(body) {
  const message = String(body.message || '').trim();
  if (!message) throw createValidationError('Message is required.');
  if (message.length > 8000) throw createValidationError('Message exceeds maximum length (8000 characters).');
  if (body.imageBase64 && String(body.imageBase64).length > 3_500_000) {
    throw createValidationError('Slide snapshot image exceeds maximum allowed size.');
  }
  return {
    ...body,
    message,
    provider: sanitizeProviderChoice(body.provider),
    providerPriority: sanitizeProviderPriority(body.providerPriority),
    mode: typeof body.mode === 'string' ? body.mode.slice(0, 40) : 'chat',
    style: typeof body.style === 'string' ? body.style.slice(0, 24) : 'balanced',
    responseLanguage: typeof body.responseLanguage === 'string' ? body.responseLanguage.slice(0, 24) : '',
    history: Array.isArray(body.history) ? body.history.slice(-10) : [],
  };
}

export function validateSpeakerNotesBody(body) {
  if (!body.slide || typeof body.slide !== 'object') {
    throw createValidationError('Slide metadata object is required.');
  }
  const style = String(body.style || 'short').trim().toLowerCase();
  if (!ALLOWED_NOTE_STYLES.has(style)) {
    throw createValidationError(`Unsupported speaker notes style "${style}".`);
  }
  return {
    ...body,
    style,
    provider: sanitizeProviderChoice(body.provider),
    providerPriority: sanitizeProviderPriority(body.providerPriority),
  };
}

export function validateIntentBody(body) {
  const transcript = String(body.transcript || '').trim();
  if (!transcript) throw createValidationError('Voice transcript is required.');
  if (transcript.length > 1000) throw createValidationError('Voice transcript is too long.');
  return {
    ...body,
    transcript,
    language: typeof body.language === 'string' ? body.language.slice(0, 24) : '',
    recentContext: Array.isArray(body.recentContext) ? body.recentContext.slice(-4) : [],
    provider: sanitizeProviderChoice(body.provider),
    providerPriority: sanitizeProviderPriority(body.providerPriority),
  };
}

export function validateRehearsalFeedbackBody(body) {
  const presentationName = String(body.presentationName || 'Untitled').slice(0, 160);
  const transcript = String(body.transcript || '').trim();
  if (!transcript && (!Array.isArray(body.slideReports) || !body.slideReports.length)) {
    throw createValidationError('Rehearsal transcript or slide reports are required.');
  }
  return {
    presentationName,
    transcript: transcript.slice(0, 12000),
    coveredConcepts: Array.isArray(body.coveredConcepts) ? body.coveredConcepts.slice(0, 80) : [],
    missingConcepts: Array.isArray(body.missingConcepts) ? body.missingConcepts.slice(0, 80) : [],
    slideReports: Array.isArray(body.slideReports) ? body.slideReports.slice(0, 60) : [],
    durationSeconds: Number(body.durationSeconds || 0),
    provider: sanitizeProviderChoice(body.provider),
    providerPriority: sanitizeProviderPriority(body.providerPriority),
  };
}

export function validateRemotePairBody(body) {
  const code = String(body.pairingCode || '').replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw createValidationError('Pairing code must be a 6-digit number.');
  }
  const deviceName = String(body.deviceName || '').trim().slice(0, 60);
  return { pairingCode: code, deviceName };
}

export function sanitizeErrorMessage(err) {
  const raw = String(err?.message || 'Internal server error');
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]')
    .replace(/sb_secret_[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]')
    .slice(0, 280);
}

function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'VALIDATION_ERROR';
  return err;
}
