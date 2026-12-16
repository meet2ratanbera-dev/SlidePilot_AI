import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService } from '../../src/services/auth-service.js';
import { requireSupabaseClient, setSupabaseClientOverride } from '../../src/services/supabase-client.js';

function createMockSupabaseAuthClient() {
  const users = new Map();
  const profiles = new Map();
  let activeUser = null;

  return {
    profiles,
    auth: {
      async getUser() {
        return { data: { user: activeUser }, error: null };
      },
      async signUp({ email, password, options }) {
        const cleanEmail = email.toLowerCase();
        if (users.has(cleanEmail)) {
          return { data: { user: null, session: null }, error: new Error('User already registered') };
        }
        const user = {
          id: `uuid-${users.size + 1}`,
          email: cleanEmail,
          password,
          user_metadata: options?.data || {},
        };
        users.set(cleanEmail, user);
        const autoConfirm = options?.data?.full_name !== 'Confirm Pending';
        if (autoConfirm) {
          activeUser = user;
        }
        return {
          data: {
            user,
            session: autoConfirm ? { access_token: 'tok', user } : null,
          },
          error: null,
        };
      },
      async signInWithPassword({ email, password }) {
        const existing = users.get(email.toLowerCase());
        if (!existing || existing.password !== password) {
          return { data: { user: null, session: null }, error: new Error('Invalid login credentials') };
        }
        activeUser = existing;
        return { data: { user: existing, session: { access_token: 'tok', user: existing } }, error: null };
      },
      async signOut() {
        activeUser = null;
        return { error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    from(table) {
      return {
        upsert(row) {
          if (table === 'profiles') profiles.set(row.id, row);
          return Promise.resolve({ data: row, error: null });
        },
      };
    },
  };
}

test('authService rejects when Supabase backend is not configured (no local fallback)', async () => {
  setSupabaseClientOverride(null);
  const unconfiguredAuth = createAuthService(requireSupabaseClient, () => false);

  assert.equal(unconfiguredAuth.isConfigured(), false);
  assert.equal(await unconfiguredAuth.getCurrentUser(), null);
  await assert.rejects(
    () => unconfiguredAuth.signUp({ name: 'Test User', email: 'user@example.com', password: 'password123' }),
    /Supabase backend is required/
  );
  await assert.rejects(
    () => unconfiguredAuth.signIn({ email: 'user@example.com', password: 'password123' }),
    /Supabase backend is required/
  );
});

test('authService enforces mandatory Supabase Auth with no default or guest account', async () => {
  const mockClient = createMockSupabaseAuthClient();
  const auth = createAuthService(() => mockClient, () => true);

  assert.equal(await auth.getCurrentUser(), null);

  // Sign up establishes Supabase session and syncs profile
  const created = await auth.signUp({
    name: 'Test User',
    email: 'user@example.com',
    password: 'password123',
  });
  assert.equal(created.needsEmailConfirmation, false);
  assert.equal(created.user?.name, 'Test User');
  assert.equal(created.user?.mode, 'supabase');
  assert.equal(mockClient.profiles.get(created.user.id)?.full_name, 'Test User');

  const active = await auth.getCurrentUser();
  assert.equal(active?.email, 'user@example.com');

  // Sign out returns session to null
  await auth.signOut();
  assert.equal(await auth.getCurrentUser(), null);

  // Wrong password fails
  await assert.rejects(
    () => auth.signIn({ email: 'user@example.com', password: 'wrongpassword' }),
    /Invalid login credentials/
  );

  // Valid login restores Supabase session
  const signedIn = await auth.signIn({
    email: 'user@example.com',
    password: 'password123',
  });
  assert.equal(signedIn.name, 'Test User');
  assert.equal((await auth.getCurrentUser())?.email, 'user@example.com');

  // Email confirmation flow surfaces needsEmailConfirmation instead of throwing
  await auth.signOut();
  const pending = await auth.signUp({
    name: 'Confirm Pending',
    email: 'pending@example.com',
    password: 'password123',
  });
  assert.equal(pending.needsEmailConfirmation, true);
  assert.equal(await auth.getCurrentUser(), null);
});
