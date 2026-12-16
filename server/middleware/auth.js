import { createClient } from '@supabase/supabase-js';

export function readBearerToken(req) {
  const header = req.headers?.authorization || '';
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function isLoopbackAddress(remoteAddress = '') {
  const addr = String(remoteAddress || '');
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr === ''
  );
}

/**
 * Creates a cryptographic Supabase JWT verifier backed by Supabase Auth `getUser(token)`.
 * Never decodes JWT claims without signature/session validation.
 */
export function createSupabaseJwtVerifier({ url, anonKey, createClientImpl = createClient } = {}) {
  const cleanUrl = String(url || '').trim();
  const cleanKey = String(anonKey || '').trim();
  if (!cleanUrl || !cleanKey) return null;

  const client = createClientImpl(cleanUrl, cleanKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return async function verifyAccessToken(token) {
    if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
      return { ok: false, status: 401, code: 'INVALID_TOKEN', error: 'Invalid authentication token.' };
    }
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user?.id) {
      const msg = String(error?.message || '').toLowerCase();
      const expired = msg.includes('expired');
      return {
        ok: false,
        status: 401,
        code: expired ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED',
        error: expired ? 'Authentication token expired. Please sign in again.' : 'Invalid or unauthorized authentication token.',
      };
    }
    return {
      ok: true,
      user: {
        id: data.user.id,
        email: data.user.email || '',
        role: data.user.role || 'authenticated',
      },
    };
  };
}

/**
 * Authenticates incoming requests for protected routes (/api/ai/*, /api/remote/sessions).
 * - When Supabase Auth / verifier is configured (or `requireAuth` is true), a valid Bearer JWT is mandatory.
 * - In local-only mode without Supabase credentials (`!requireAuth && !verifier`), only local loopback requests are permitted.
 */
export async function authenticateApiRequest(req, { verifier = null, requireAuth = false, allowLocalLoopback = true } = {}) {
  const token = readBearerToken(req);

  if (token) {
    if (!verifier) {
      return {
        ok: false,
        status: 503,
        code: 'AUTH_NOT_CONFIGURED',
        error: 'Server Supabase authentication verifier is not configured.',
      };
    }
    const verified = await verifier(token);
    if (!verified?.ok) return verified;
    return {
      ok: true,
      mode: 'cloud',
      user: verified.user,
      token,
    };
  }

  if (!requireAuth) {
    if (allowLocalLoopback && isLoopbackAddress(req.socket?.remoteAddress)) {
      return {
        ok: true,
        mode: 'local',
        user: { id: 'local-loopback', email: '', role: 'local' },
      };
    }
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Authentication is required for non-loopback requests.',
    };
  }

  return {
    ok: false,
    status: 401,
    code: 'MISSING_TOKEN',
    error: 'Missing Authorization Bearer token. Sign in with Supabase Cloud to access this endpoint.',
  };
}
