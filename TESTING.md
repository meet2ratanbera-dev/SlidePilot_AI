# SlidePilot AI v3.0 — Testing Guide

## Test Commands

| Command | Scope | Requires Supabase |
|---|---|---|
| `npm test` | All Node.js unit & integration tests (`tests/unit/*.test.mjs`, `tests/integration/*.test.mjs`) | No |
| `npm run test:unit` | Unit tests only | No |
| `npm run test:integration` | API server, security middleware, and window-bridge integration tests | No |
| `npm run test:e2e:local` | Playwright browser E2E for Local Mode and Smartphone Remote (`tests/e2e/app.spec.mjs`, `tests/e2e/remote.spec.mjs`) | No |
| `npm run test:e2e:cloud` | Live Supabase Auth & protected API E2E (`tests/e2e/supabase-live.spec.mjs`) | Yes (`E2E_*` env vars) |
| `npm run test:e2e` | Runs all E2E specs (skips cloud spec cleanly when `E2E_*` vars are unset) | Optional |

## Suite Breakdown

### 1. Unit Tests (`tests/unit/`)
- `auth-service.test.mjs`: Local PBKDF2 sign-up/login/logout, no default/guest account, plus Supabase Cloud Auth + email confirmation + access token retrieval.
- `isolation.test.mjs`: Per-user isolation across IndexedDB v4 (`files`, `speaker_notes`, `ai_chats`, `analytics_sessions`, `rehearsal_sessions`), duplicate filename disambiguation, slide bookmarks, backup export/import/clear, and non-destructive v1 → v4 IndexedDB migration.
- `preferences-service.test.mjs`: Legacy `localStorage` key migration (`slidepilot-theme`, `slidepilot-voice-lang`, `slidepilot-voice-tts`, `slidepilot-wake-word`), clamping/validation, and timestamp conflict protection during Cloud sync.
- `rehearsal.test.mjs`: Key concept extraction, transcript coverage evaluation, and offline Rehearsal Mode lifecycle without an AI API.
- `analytics.test.mjs`: Live & rehearsal aggregation and CSV export formatting.
- `command-nlp.test.mjs`: Spoken numbers (1–99), navigation, search, zoom/pan, AI commands, multilingual cues, and annotation/speaker-notes voice commands.
- `controls.test.mjs`, `helpers.test.mjs`: Laser/pen/spotlight controllers, UUID generation, file validation, BM25 retrieval, XSS-safe markdown rendering, and formatting helpers.

### 2. Integration & Security Tests (`tests/integration/`)
- `api-server.test.mjs`: `/api/ai/status` secret hygiene, SSE streaming chat, AI voice intent, and mobile remote pairing.
- `security.test.mjs`: Missing/invalid/expired/valid JWT checks (`401`/`200`), disallowed CORS origins (`403`), Content-Type enforcement (`415`), payload validation (`400`), sliding-window rate limiting (`429`), remote session expiration & command bounds, and `Ollama -> Gemini -> Groq -> OpenRouter` fallback + paid OpenRouter model rejection.
- `remote-control.test.mjs`: Secure pairing code generation, invalid/expired/reused pairing codes (`404`/`410`), failed-attempt rate limiting, WebSocket `/ws/remote` bidirectional sync, reconnection, command deduplication, multi-device management, LAN discovery/CORS checks, and Internet Mode HTTPS enforcement.
- `window-bridge.test.mjs`: `postMessage` origin verification and projector lifecycle sync.

### 3. Live Supabase E2E Setup (`tests/e2e/supabase-live.spec.mjs`)
To run live cloud E2E tests against a dedicated **test** Supabase project (never production):
1. Apply `server/schema/supabase-schema.sql` in the test project.
2. Create a confirmed test account (or confirm via email / Supabase Dashboard).
3. Export environment variables in your shell or CI secrets:
   ```env
   E2E_SUPABASE_URL=https://<test-project>.supabase.co
   E2E_SUPABASE_ANON_KEY=<test-publishable-or-anon-key>
   E2E_TEST_EMAIL=e2e-test@example.com
   E2E_TEST_PASSWORD=<test-password>
   ```
4. Run `npm run test:e2e:cloud`. When those variables are omitted, Playwright skips the cloud spec without falsely reporting a pass.
