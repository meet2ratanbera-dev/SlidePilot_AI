import { createClient } from '@supabase/supabase-js';

let cachedClient = null;
let initialized = false;
let clientOverride = null;

function readEnv(key) {
  return import.meta.env?.[key]?.trim() || '';
}

export function getSupabaseConfig() {
  const url = readEnv('VITE_SUPABASE_URL');
  const key = readEnv('VITE_SUPABASE_ANON_KEY') || readEnv('VITE_SUPABASE_PUBLISHABLE_KEY');
  return { url, key };
}

export function isSupabaseConfigured() {
  if (clientOverride) return true;
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

export function getSupabaseBucket() {
  return readEnv('VITE_SUPABASE_STORAGE_BUCKET') || 'presentations';
}

export function setSupabaseClientOverride(client) {
  clientOverride = client || null;
}

export function getSupabaseClient() {
  if (clientOverride) return clientOverride;
  if (initialized) return cachedClient;
  initialized = true;
  if (!isSupabaseConfigured()) {
    cachedClient = null;
    return null;
  }
  const { url, key } = getSupabaseConfig();
  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
}

export function requireSupabaseClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase backend is required. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
    );
  }
  return client;
}
