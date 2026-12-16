# SlidePilot AI v3.0 — Centralized Preferences Guide

Preferences are managed centrally by `src/services/preferences-service.js` and persisted under `localStorage["slidepilot-preferences"]` with timestamped synchronization to Supabase `public.profiles.preferences` in Cloud Mode.

## Supported Schema & Defaults

| Category | Key | Type / Values | Default |
|---|---|---|---|
| Appearance | `theme` | `'dark' \| 'light' \| 'system'` | `'dark'` |
| Appearance | `ui_scale` | `0.85 .. 1.2` | `1` |
| Voice | `voice_language` | `'en-IN' \| 'en-US' \| 'hi-IN' \| 'bn-IN'` | `'en-IN'` |
| Voice | `voice_tts` | `boolean` | `true` |
| Voice | `wake_word` | `boolean` | `false` |
| Voice | `voice_volume` | `0 .. 1` | `1` |
| Voice | `voice_rate` | `0.75 .. 1.5` | `1.04` |
| Presentation | `default_zoom` | `0.75 .. 1.5` | `1` |
| Presentation | `pointer_size` | `'sm' \| 'md' \| 'lg'` | `'md'` |
| Presentation | `spotlight_radius` | `0.08 .. 0.34` | `0.16` |
| Presentation | `default_presentation_mode` | `'projector' \| 'rehearsal'` | `'projector'` |
| AI | `ai_provider` | `'auto' \| 'ollama' \| 'gemini' \| 'groq' \| 'openrouter'` | `'auto'` |
| AI | `ai_model` | `string` (max 100 chars) | `''` |
| AI | `ai_response_style` | `'concise' \| 'balanced' \| 'detailed'` | `'balanced'` |
| AI | `ai_streaming` | `boolean` | `true` |
| Accessibility | `reduced_motion` | `boolean` | `false` |
| Accessibility | `keyboard_shortcuts_enabled` | `boolean` | `true` |

## Legacy Key Migration

On first load, if `slidepilot-preferences` is absent, `preferencesService` reads and migrates:
- `slidepilot-theme` → `theme`
- `slidepilot-voice-lang` → `voice_language`
- `slidepilot-voice-tts` → `voice_tts`
- `slidepilot-wake-word` → `wake_word`

Existing user settings are preserved and mirrored back to those legacy keys for backward compatibility.

## Local & Cloud Synchronization

- **Local Mode:** Preferences load immediately from `localStorage` and validate/clamp all numeric and enum values before saving.
- **Cloud Mode:** When authenticated with Supabase, `loadUserPreferences` compares `updated_at` timestamps between local state and `public.profiles.preferences`. Cloud values overwrite local state **only** if cloud `updated_at` is strictly newer; otherwise newer local changes sync upward without overwrite. Sync failures are handled silently without losing local state, and an in-flight guard prevents sync loops.
