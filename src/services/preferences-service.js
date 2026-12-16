import { STORAGE_KEYS } from '../utils/constants.js';
import { getSupabaseClient, isSupabaseConfigured } from './supabase-client.js';

export const DEFAULT_PREFERENCES = {
  theme: 'dark',
  ui_scale: 1,
  voice_language: 'en-IN',
  voice_tts: true,
  wake_word: false,
  voice_volume: 1,
  voice_rate: 1.04,
  default_zoom: 1,
  pointer_size: 'md',
  spotlight_radius: 0.16,
  default_presentation_mode: 'projector',
  ai_provider: 'auto',
  ai_model: '',
  ai_response_style: 'balanced',
  ai_streaming: true,
  reduced_motion: false,
  keyboard_shortcuts_enabled: true,
};

const VALIDATORS = {
  theme: v => (['dark', 'light', 'system'].includes(v) ? v : DEFAULT_PREFERENCES.theme),
  ui_scale: v => clampNumber(v, 0.85, 1.2, DEFAULT_PREFERENCES.ui_scale),
  voice_language: v => (['en-IN', 'en-US', 'hi-IN', 'bn-IN'].includes(v) ? v : DEFAULT_PREFERENCES.voice_language),
  voice_tts: v => Boolean(v),
  wake_word: v => Boolean(v),
  voice_volume: v => clampNumber(v, 0, 1, DEFAULT_PREFERENCES.voice_volume),
  voice_rate: v => clampNumber(v, 0.75, 1.5, DEFAULT_PREFERENCES.voice_rate),
  default_zoom: v => clampNumber(v, 0.75, 1.5, DEFAULT_PREFERENCES.default_zoom),
  pointer_size: v => (['sm', 'md', 'lg'].includes(v) ? v : DEFAULT_PREFERENCES.pointer_size),
  spotlight_radius: v => clampNumber(v, 0.08, 0.34, DEFAULT_PREFERENCES.spotlight_radius),
  default_presentation_mode: v => (['projector', 'rehearsal'].includes(v) ? v : DEFAULT_PREFERENCES.default_presentation_mode),
  ai_provider: v => (['auto', 'ollama', 'gemini', 'groq', 'openrouter'].includes(v) ? v : DEFAULT_PREFERENCES.ai_provider),
  ai_model: v => String(v || '').trim().slice(0, 100),
  ai_response_style: v => (['concise', 'balanced', 'detailed'].includes(v) ? v : DEFAULT_PREFERENCES.ai_response_style),
  ai_streaming: v => Boolean(v),
  reduced_motion: v => Boolean(v),
  keyboard_shortcuts_enabled: v => Boolean(v),
};

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Number(n.toFixed(2))));
}

function sanitizePreferences(raw = {}) {
  const clean = { ...DEFAULT_PREFERENCES };
  for (const [key, validate] of Object.entries(VALIDATORS)) {
    if (raw[key] !== undefined) {
      clean[key] = validate(raw[key]);
    }
  }
  return clean;
}

function readLegacyPreferences() {
  if (typeof localStorage === 'undefined') return {};
  const legacy = {};
  const theme = localStorage.getItem(STORAGE_KEYS.THEME);
  if (theme === 'light' || theme === 'dark' || theme === 'system') legacy.theme = theme;

  const lang = localStorage.getItem(STORAGE_KEYS.VOICE_LANG);
  if (lang) legacy.voice_language = lang;

  const tts = localStorage.getItem(STORAGE_KEYS.VOICE_TTS);
  if (tts === 'true' || tts === 'false') legacy.voice_tts = tts === 'true';

  const wake = localStorage.getItem(STORAGE_KEYS.WAKE_WORD_ENABLED);
  if (wake === 'true' || wake === 'false') legacy.wake_word = wake === 'true';
  return legacy;
}

function mirrorLegacyKeys(prefs) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.THEME, prefs.theme);
  localStorage.setItem(STORAGE_KEYS.VOICE_LANG, prefs.voice_language);
  localStorage.setItem(STORAGE_KEYS.VOICE_TTS, String(prefs.voice_tts));
  localStorage.setItem(STORAGE_KEYS.WAKE_WORD_ENABLED, String(prefs.wake_word));
}

export function createPreferencesService({
  getSupabase = getSupabaseClient,
  isCloudConfigured = isSupabaseConfigured,
} = {}) {
  let state = loadInitialRecord();
  let syncing = false;
  const listeners = new Set();

  function loadInitialRecord() {
    if (typeof localStorage === 'undefined') {
      return { prefs: { ...DEFAULT_PREFERENCES }, updatedAt: null };
    }
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.PREFERENCES) || 'null');
      if (saved && typeof saved === 'object' && saved.prefs) {
        return {
          prefs: sanitizePreferences(saved.prefs),
          updatedAt: saved.updatedAt || null,
        };
      }
    } catch {}

    // Migrate legacy keys without losing existing user preferences
    const legacy = readLegacyPreferences();
    const migrated = sanitizePreferences(legacy);
    const hasLegacy = Object.keys(legacy).length > 0;
    const record = {
      prefs: migrated,
      updatedAt: hasLegacy ? new Date().toISOString() : null,
    };
    persistLocal(record);
    return record;
  }

  function persistLocal(record) {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEYS.PREFERENCES, JSON.stringify(record));
    mirrorLegacyKeys(record.prefs);
  }

  function emitChange() {
    const snapshot = getAllPreferences();
    for (const cb of listeners) {
      try { cb(snapshot); } catch {}
    }
  }

  function getPreference(key) {
    if (!(key in DEFAULT_PREFERENCES)) return undefined;
    return state.prefs[key];
  }

  function getAllPreferences() {
    return { ...state.prefs };
  }

  function setPreference(key, value) {
    if (!(key in VALIDATORS)) {
      throw new Error(`Unknown preference key: ${key}`);
    }
    const nextValue = VALIDATORS[key](value);
    state = {
      prefs: { ...state.prefs, [key]: nextValue },
      updatedAt: new Date().toISOString(),
    };
    persistLocal(state);
    emitChange();
    return nextValue;
  }

  function setPreferences(patch = {}) {
    const next = { ...state.prefs };
    for (const [key, value] of Object.entries(patch)) {
      if (key in VALIDATORS) {
        next[key] = VALIDATORS[key](value);
      }
    }
    state = {
      prefs: next,
      updatedAt: new Date().toISOString(),
    };
    persistLocal(state);
    emitChange();
    return getAllPreferences();
  }

  function resetPreferences() {
    state = {
      prefs: { ...DEFAULT_PREFERENCES },
      updatedAt: new Date().toISOString(),
    };
    persistLocal(state);
    emitChange();
    return getAllPreferences();
  }

  async function loadUserPreferences({ userId } = {}) {
    if (!userId || !isCloudConfigured()) return getAllPreferences();
    const supabase = getSupabase();
    if (!supabase) return getAllPreferences();

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('preferred_voice_lang, preferences, updated_at')
        .eq('id', userId)
        .maybeSingle();

      if (error || !data) return getAllPreferences();

      const cloudPrefsObj = data.preferences && typeof data.preferences === 'object' ? data.preferences : {};
      const cloudUpdatedAt = cloudPrefsObj.updated_at || data.updated_at || null;
      const localTime = state.updatedAt ? new Date(state.updatedAt).getTime() : 0;
      const cloudTime = cloudUpdatedAt ? new Date(cloudUpdatedAt).getTime() : 0;

      if (Object.keys(cloudPrefsObj).length > 0 && cloudTime > localTime) {
        const merged = sanitizePreferences({
          ...state.prefs,
          ...cloudPrefsObj,
          ...(data.preferred_voice_lang && !cloudPrefsObj.voice_language
            ? { voice_language: data.preferred_voice_lang }
            : {}),
        });
        state = { prefs: merged, updatedAt: cloudUpdatedAt };
        persistLocal(state);
        emitChange();
      } else if (localTime > cloudTime) {
        await syncPreferences({ userId });
      }
    } catch {
      // Network failure: preserve local preferences gracefully
    }
    return getAllPreferences();
  }

  async function syncPreferences({ userId } = {}) {
    if (syncing || !userId || !isCloudConfigured()) return { synced: false };
    const supabase = getSupabase();
    if (!supabase) return { synced: false };

    syncing = true;
    try {
      const now = state.updatedAt || new Date().toISOString();
      const { error } = await supabase.from('profiles').upsert({
        id: userId,
        preferred_voice_lang: state.prefs.voice_language,
        preferences: { ...state.prefs, updated_at: now },
        updated_at: now,
      });
      if (error) return { synced: false, error: error.message };
      return { synced: true, updatedAt: now };
    } catch (err) {
      return { synced: false, error: err?.message || 'Sync failed' };
    } finally {
      syncing = false;
    }
  }

  function resolveEffectiveTheme(theme = state.prefs.theme) {
    if (theme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return theme === 'light' ? 'light' : 'dark';
  }

  function applyDocumentPreferences(prefs = state.prefs) {
    if (typeof document === 'undefined') return;
    const effectiveTheme = resolveEffectiveTheme(prefs.theme);
    document.body.classList.toggle('light', effectiveTheme === 'light');
    document.body.classList.toggle('reduced-motion', Boolean(prefs.reduced_motion));
    document.documentElement.style.fontSize = `${Math.round((prefs.ui_scale || 1) * 16)}px`;
  }

  function subscribe(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
  }

  return {
    getPreference,
    setPreference,
    setPreferences,
    getAllPreferences,
    resetPreferences,
    loadUserPreferences,
    syncPreferences,
    resolveEffectiveTheme,
    applyDocumentPreferences,
    subscribe,
  };
}

export const preferencesService = createPreferencesService();
