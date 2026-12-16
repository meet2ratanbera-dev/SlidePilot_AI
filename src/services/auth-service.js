import { STORAGE_KEYS } from '../utils/constants.js';
import { bytesToHex, hexToBytes } from '../utils/helpers.js';
import { isValidEmail } from '../utils/validators.js';
import { getSupabaseClient, isSupabaseConfigured } from './supabase-client.js';

async function hashLocalPassword(password, saltHex) {
  if (!crypto?.subtle) {
    throw new Error('Secure local sign-in requires localhost or HTTPS.');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const result = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: 120000, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(new Uint8Array(result));
}

function readLocalAccountsMap() {
  let map = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_ACCOUNTS) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      map = parsed;
    }
  } catch {
    map = {};
  }

  // Migrate legacy single-account key if present
  try {
    const legacy = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_ACCOUNT) || 'null');
    if (legacy?.email && legacy?.passwordHash && !map[legacy.email]) {
      map[legacy.email] = legacy;
      localStorage.setItem(STORAGE_KEYS.LOCAL_ACCOUNTS, JSON.stringify(map));
    }
  } catch {
    // Ignore malformed legacy entry
  }

  return map;
}

function writeLocalAccountsMap(map) {
  localStorage.setItem(STORAGE_KEYS.LOCAL_ACCOUNTS, JSON.stringify(map));
}

function mapSupabaseUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Presenter',
    email: user.email || '',
    avatarUrl: user.user_metadata?.avatar_url || null,
    mode: 'cloud',
  };
}

export function createAuthService({
  getSupabase = getSupabaseClient,
  isCloudConfigured = isSupabaseConfigured,
} = {}) {
  return {
    isCloudAuthAvailable() {
      return isCloudConfigured();
    },

    hasAnyLocalAccount() {
      if (typeof localStorage === 'undefined') return false;
      return Object.keys(readLocalAccountsMap()).length > 0;
    },

    getLastSignedInEmail() {
      if (typeof localStorage === 'undefined') return '';
      return localStorage.getItem(STORAGE_KEYS.SESSION_ACTIVE_USER) || '';
    },

    async getAccessToken() {
      if (!isCloudConfigured()) return null;
      const supabase = getSupabase();
      if (!supabase?.auth?.getSession) return null;
      const { data } = await supabase.auth.getSession();
      return data?.session?.access_token || null;
    },

    /**
     * Returns the currently authenticated user or `null`.
     * There is NO default or guest account.
     */
    async getCurrentUser() {
      if (isCloudConfigured()) {
        try {
          const supabase = getSupabase();
          const { data, error } = await supabase.auth.getUser();
          if (!error && data?.user) {
            return mapSupabaseUser(data.user);
          }
        } catch {
          // Fall through to local session verification if offline
        }
      }

      if (typeof localStorage === 'undefined') return null;
      const sessionEmail = localStorage.getItem(STORAGE_KEYS.SESSION_ACTIVE_USER);
      if (!sessionEmail) return null;

      const accounts = readLocalAccountsMap();
      const account = accounts[sessionEmail.toLowerCase()];
      if (!account) {
        localStorage.removeItem(STORAGE_KEYS.SESSION_ACTIVE_USER);
        return null;
      }

      return {
        id: `local-${account.email}`,
        name: account.name || account.email.split('@')[0],
        email: account.email,
        mode: 'local',
      };
    },

    async signUpLocal({ name, email, password }) {
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanName) throw new Error('Enter your full name.');
      if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
      if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');

      const accounts = readLocalAccountsMap();
      if (accounts[cleanEmail]) {
        throw new Error('An account with this email already exists. Please log in instead.');
      }

      const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      const passwordHash = await hashLocalPassword(password, saltHex);
      const account = {
        name: cleanName,
        email: cleanEmail,
        salt: saltHex,
        passwordHash,
        createdAt: new Date().toISOString(),
      };

      accounts[cleanEmail] = account;
      writeLocalAccountsMap(accounts);
      localStorage.setItem(STORAGE_KEYS.SESSION_ACTIVE_USER, cleanEmail);

      return {
        id: `local-${account.email}`,
        name: account.name,
        email: account.email,
        mode: 'local',
      };
    },

    async signInLocal({ email, password }) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      const accounts = readLocalAccountsMap();
      const existing = accounts[cleanEmail];
      if (!existing) {
        throw new Error('No account found for that email. Sign up first to create an account.');
      }
      const passwordHash = await hashLocalPassword(password, existing.salt);
      if (passwordHash !== existing.passwordHash) {
        throw new Error('Incorrect password. Please try again.');
      }
      localStorage.setItem(STORAGE_KEYS.SESSION_ACTIVE_USER, cleanEmail);
      return {
        id: `local-${existing.email}`,
        name: existing.name || existing.email.split('@')[0],
        email: existing.email,
        mode: 'local',
      };
    },

    async signUpCloud({ name, email, password }) {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured. Using Local Mode.');
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanName) throw new Error('Enter your full name.');
      if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
      if (String(password || '').length < 8) throw new Error('Password must be at least 8 characters.');

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { full_name: cleanName } },
      });
      if (error) throw error;
      if (data?.session && data?.user) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          full_name: cleanName,
          updated_at: new Date().toISOString(),
        }).catch(() => {});
      }
      return {
        user: mapSupabaseUser(data?.user),
        needsEmailConfirmation: Boolean(!data?.session),
      };
    },

    async signInCloud({ email, password }) {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase is not configured. Using Local Mode.');
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
      if (!password) throw new Error('Enter your password.');

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) throw error;
      if (!data?.user) throw new Error('Could not establish Supabase session.');
      await supabase.from('profiles').upsert({
        id: data.user.id,
        full_name: data.user.user_metadata?.full_name || cleanEmail.split('@')[0],
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      return mapSupabaseUser(data.user);
    },

    async signInWithGoogle() {
      const supabase = getSupabase();
      if (!supabase) {
        throw new Error('Google Sign-In requires Supabase configuration (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY). Use local sign-up or login below.');
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    },

    async signOut() {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STORAGE_KEYS.SESSION_ACTIVE_USER);
      }
      const supabase = isCloudConfigured() ? getSupabase() : null;
      if (supabase) {
        await supabase.auth.signOut().catch(() => {});
      }
    },

    onAuthStateChange(callback) {
      if (!isCloudConfigured()) return () => {};
      const supabase = getSupabase();
      if (!supabase?.auth?.onAuthStateChange) return () => {};
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        callback?.(event, session?.user ? mapSupabaseUser(session.user) : null);
      });
      return () => data?.subscription?.unsubscribe?.();
    },
  };
}

export const authService = createAuthService();
