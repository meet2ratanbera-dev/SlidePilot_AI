import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService } from '../../src/services/auth-service.js';

function installBrowserMocks() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: key => store.delete(key),
    clear: () => store.clear(),
  };
}

test('authService enforces mandatory local login/signup with no default or guest account', async () => {
  installBrowserMocks();
  const localOnlyAuth = createAuthService({ isCloudConfigured: () => false });

  assert.equal(await localOnlyAuth.getCurrentUser(), null);
  assert.equal(localOnlyAuth.hasAnyLocalAccount(), false);

  const created = await localOnlyAuth.signUpLocal({
    name: 'Test User',
    email: 'user@example.com',
    password: 'password123',
  });
  assert.equal(created.name, 'Test User');
  assert.equal(created.email, 'user@example.com');
  assert.equal(created.mode, 'local');
  assert.equal(localOnlyAuth.hasAnyLocalAccount(), true);

  const active = await localOnlyAuth.getCurrentUser();
  assert.equal(active?.email, 'user@example.com');

  await localOnlyAuth.signOut();
  assert.equal(await localOnlyAuth.getCurrentUser(), null);

  await assert.rejects(
    () => localOnlyAuth.signInLocal({ email: 'user@example.com', password: 'wrongpassword' }),
    /Incorrect password/
  );

  const signedIn = await localOnlyAuth.signInLocal({
    email: 'user@example.com',
    password: 'password123',
  });
  assert.equal(signedIn.name, 'Test User');
  assert.equal((await localOnlyAuth.getCurrentUser())?.email, 'user@example.com');
});

test('authService supports optional Supabase Cloud Auth, email confirmation, and access tokens', async () => {
  installBrowserMocks();
  let cloudUser = null;
  let cloudToken = null;
  const mockSupabase = {
    auth: {
      async getUser() {
        return { data: { user: cloudUser }, error: null };
      },
      async getSession() {
        return { data: { session: cloudToken ? { access_token: cloudToken } : null } };
      },
      async signUp({ email, options }) {
        return {
          data: {
            user: { id: 'supa-1', email, user_metadata: options?.data || {} },
            session: null,
          },
          error: null,
        };
      },
      async signInWithPassword({ email }) {
        cloudUser = { id: 'supa-1', email, user_metadata: { full_name: 'Cloud User' } };
        cloudToken = 'header.payload.signature';
        return { data: { user: cloudUser, session: { access_token: cloudToken } }, error: null };
      },
      async signOut() {
        cloudUser = null;
        cloudToken = null;
        return { error: null };
      },
    },
    from() {
      return { upsert: async () => ({ error: null }) };
    },
  };

  const cloudAuth = createAuthService({
    getSupabase: () => mockSupabase,
    isCloudConfigured: () => true,
  });

  const signUpRes = await cloudAuth.signUpCloud({
    name: 'Cloud User',
    email: 'cloud@example.com',
    password: 'password123',
  });
  assert.equal(signUpRes.needsEmailConfirmation, true);

  const signedIn = await cloudAuth.signInCloud({
    email: 'cloud@example.com',
    password: 'password123',
  });
  assert.equal(signedIn.mode, 'cloud');
  assert.equal(await cloudAuth.getAccessToken(), 'header.payload.signature');
  assert.equal((await cloudAuth.getCurrentUser())?.id, 'supa-1');

  await cloudAuth.signOut();
  assert.equal(await cloudAuth.getCurrentUser(), null);
});
