import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEYS } from '../../src/utils/constants.js';
import { createPreferencesService, DEFAULT_PREFERENCES } from '../../src/services/preferences-service.js';

function createStorageMock(initial = {}) {
  const store = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

test('preferencesService migrates legacy localStorage keys without resetting user settings', () => {
  createStorageMock({
    [STORAGE_KEYS.THEME]: 'light',
    [STORAGE_KEYS.VOICE_LANG]: 'hi-IN',
    [STORAGE_KEYS.VOICE_TTS]: 'false',
    [STORAGE_KEYS.WAKE_WORD_ENABLED]: 'true',
  });

  const prefsSvc = createPreferencesService({ isCloudConfigured: () => false });
  const prefs = prefsSvc.getAllPreferences();

  assert.equal(prefs.theme, 'light');
  assert.equal(prefs.voice_language, 'hi-IN');
  assert.equal(prefs.voice_tts, false);
  assert.equal(prefs.wake_word, true);
});

test('preferencesService validates values and prevents stale cloud overwrites', async () => {
  createStorageMock();
  const newerLocalTime = '2026-12-16T12:00:00.000Z';
  const olderCloudTime = '2026-12-15T12:00:00.000Z';

  let upsertedPayload = null;
  const mockSupabase = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return {
                    data: {
                      preferred_voice_lang: 'en-US',
                      preferences: { theme: 'light', updated_at: olderCloudTime },
                      updated_at: olderCloudTime,
                    },
                    error: null,
                  };
                },
              };
            },
          };
        },
        async upsert(payload) {
          upsertedPayload = payload;
          return { error: null };
        },
      };
    },
  };

  const svc = createPreferencesService({
    getSupabase: () => mockSupabase,
    isCloudConfigured: () => true,
  });

  svc.setPreference('theme', 'dark');
  svc.setPreference('voice_rate', 5); // clamped to 1.5
  assert.equal(svc.getPreference('voice_rate'), 1.5);

  // Force local timestamp newer than cloud
  const raw = JSON.parse(globalThis.localStorage.getItem(STORAGE_KEYS.PREFERENCES));
  raw.updatedAt = newerLocalTime;
  globalThis.localStorage.setItem(STORAGE_KEYS.PREFERENCES, JSON.stringify(raw));

  const svc2 = createPreferencesService({
    getSupabase: () => mockSupabase,
    isCloudConfigured: () => true,
  });
  await svc2.loadUserPreferences({ userId: 'user-1' });

  // Newer local theme ('dark') must NOT be overwritten by older cloud ('light')
  assert.equal(svc2.getPreference('theme'), 'dark');
  assert.equal(upsertedPayload?.preferences?.theme, 'dark');

  svc2.resetPreferences();
  assert.deepEqual(svc2.getAllPreferences(), DEFAULT_PREFERENCES);
});
