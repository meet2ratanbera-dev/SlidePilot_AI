import { isValidEmail } from '../utils/validators.js';
import { isSupabaseConfigured, requireSupabaseClient } from './supabase-client.js';

function mapSupabaseUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Presenter',
    email: user.email || '',
    avatarUrl: user.user_metadata?.avatar_url || null,
    mode: 'supabase',
  };
}

async function syncUserProfile(supabase, user, fullName = null) {
  if (!user?.id) return;
  const resolvedName = fullName || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Presenter';
  await supabase.from('profiles').upsert({
    id: user.id,
    full_name: resolvedName,
    avatar_url: user.user_metadata?.avatar_url || null,
    updated_at: new Date().toISOString(),
  }).catch(() => {});
}

export function createAuthService(getClient = requireSupabaseClient, checkConfigured = isSupabaseConfigured) {
  return {
    isConfigured() {
      return checkConfigured();
    },

    /**
     * Returns the currently authenticated Supabase user or `null`.
     * There is NO local fallback or guest account.
     */
    async getCurrentUser() {
      if (!checkConfigured()) return null;
      const supabase = getClient();
      const { data, error } = await supabase.auth.getUser();
      if (error || !data?.user) return null;
      return mapSupabaseUser(data.user);
    },

    async signUp({ name, email, password }) {
      const supabase = getClient();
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

      const user = mapSupabaseUser(data?.user);
      if (data?.session && data?.user) {
        await syncUserProfile(supabase, data.user, cleanName);
      }

      return {
        user,
        needsEmailConfirmation: Boolean(!data?.session),
      };
    },

    async signIn({ email, password }) {
      const supabase = getClient();
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
      if (!password) throw new Error('Enter your password.');

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) throw error;
      if (!data?.user) throw new Error('Could not establish Supabase session.');

      await syncUserProfile(supabase, data.user);
      return mapSupabaseUser(data.user);
    },

    async signInWithGoogle() {
      const supabase = getClient();
      const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: redirectTo ? { redirectTo } : undefined,
      });
      if (error) throw error;
    },

    async signOut() {
      if (!checkConfigured()) return;
      const supabase = getClient();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    },

    onAuthStateChange(callback) {
      if (!checkConfigured()) return () => {};
      const supabase = getClient();
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        const user = session?.user ? mapSupabaseUser(session.user) : null;
        if (event === 'SIGNED_IN' && session?.user) {
          syncUserProfile(supabase, session.user);
        }
        callback?.(event, user);
      });
      return () => data?.subscription?.unsubscribe?.();
    },
  };
}

export const authService = createAuthService();
