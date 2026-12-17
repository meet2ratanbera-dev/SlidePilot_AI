import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnvFile(rootDir = resolve(import.meta.dirname, '..')) {
  const envPath = resolve(rootDir, '.env');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

export function parseCsvList(value, fallback = []) {
  const items = String(value || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  return items.length ? items : fallback;
}

export function getServerConfig() {
  loadEnvFile();

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
  const remoteLanEnabled = process.env.REMOTE_LAN_ENABLED !== 'false';

  const publicRemoteUrl = (process.env.REMOTE_PUBLIC_URL || process.env.VITE_REMOTE_PUBLIC_URL || '').trim();
  const defaultOrigins = [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
    'http://127.0.0.1:8787',
    'http://localhost:8787',
  ];
  for (const extra of [publicRemoteUrl, process.env.FRONTEND_URL]) {
    if (extra) {
      try {
        defaultOrigins.push(new URL(extra).origin);
      } catch {}
    }
  }

  return {
    port: Number(process.env.PORT || process.env.API_PORT || 8787),
    host: process.env.API_HOST || (remoteLanEnabled ? '0.0.0.0' : '127.0.0.1'),
    vitePort: Number(process.env.VITE_PORT || 5173),
    remoteLan: {
      enabled: remoteLanEnabled,
      publicRemoteUrl,
    },
    aiProvider: (process.env.AI_PROVIDER || 'ollama').toLowerCase(),
    aiPriority: parseCsvList(
      process.env.AI_PROVIDER_PRIORITY,
      ['ollama', 'gemini', 'groq', 'openrouter']
    ).map(p => p.toLowerCase()),
    supabase: {
      url: supabaseUrl,
      anonKey: supabaseAnonKey,
      configured: supabaseConfigured,
    },
    security: {
      requireAuth: process.env.REQUIRE_API_AUTH === 'true',
      allowLocalLoopbackWithoutSupabase: process.env.ALLOW_LOCAL_MODE_API !== 'false',
      allowedOrigins: parseCsvList(process.env.ALLOWED_ORIGINS, defaultOrigins),
      rateLimit: {
        windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000),
        aiMax: Number(process.env.RATE_LIMIT_AI_MAX || 40),
        remoteCreateMax: Number(process.env.RATE_LIMIT_REMOTE_CREATE_MAX || 12),
        remotePairMax: Number(process.env.RATE_LIMIT_REMOTE_PAIR_MAX || 15),
        remotePairFailMax: Number(process.env.RATE_LIMIT_REMOTE_PAIR_FAIL_MAX || 8),
      },
    },
    gemini: {
      apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    },
    groq: {
      apiKey: process.env.GROQ_API_KEY || '',
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    },
    openrouter: {
      apiKey: process.env.OPENROUTER_API_KEY || '',
      model: process.env.OPENROUTER_MODEL || 'openrouter/free',
    },
    ollama: {
      enabled: process.env.OLLAMA_ENABLED === 'true',
      baseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
      model: process.env.OLLAMA_MODEL || 'llama3.2',
    },
  };
}
