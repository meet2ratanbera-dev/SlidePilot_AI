# Changelog

## [3.0.0] - 2026-12-16

### Added
- **Presentation Rehearsal Mode** (`src/modules/rehearsal.js`, `src/components/rehearsal-view.js`): Slide-by-slide practice timer, live speech transcription (`SpeechRecognition`) + manual transcript editing, key concept coverage vs missing concepts analysis, optional AI suggestions (`/api/ai/rehearsal-feedback`), and saved rehearsal history (`rehearsal_sessions` in IndexedDB v4 & Supabase).
- **Backend Security Middleware** (`server/middleware/auth.js`, `server/middleware/rate-limit.js`, `server/middleware/validation.js`): Cryptographic Supabase JWT verification (`auth.getUser(token)`), sliding-window rate limiting (HTTP `429`), strict CORS origin checks (`403`), Content-Type & payload size validation, and secret-redacting error sanitization.
- **Free-First AI Provider Fallback & Local Extractive Mode** (`server/providers/provider-registry.js`, `src/modules/local-ai-fallback.js`): Configurable `Ollama -> Gemini -> Groq -> OpenRouter -> Local Extractive Fallback` chain with strict `:free`-only OpenRouter enforcement (`isFreeOpenRouterModel`) and multimodal honesty checks.
- **Centralized Preferences Service** (`src/services/preferences-service.js`): Schema-validated preferences across Appearance, Voice, AI, Presentation Controls, and Accessibility, legacy `localStorage` key migration, and timestamp-safe Cloud Mode sync via `profiles.preferences`.
- **Upgraded AI Copilot, Speaker Notes, Presenter Console & Remote**:
  - 11 AI Copilot quick actions, provider selector, Regenerate response, and error display (`src/components/ai-chat.js`).
  - 7 speaker note generation styles, copy, and `.txt` export + Slide Bookmarks (`B` key & chips) in `src/components/presenter-console.js`.
  - Lucide SVG icons (`src/utils/icons.js`), v3.0 dark glass design tokens (`#0B1020`, `#111827`, `#7C83FF`, `#38BDF8`, `#22C55E`, `#F59E0B`), and `.reduced-motion` accessibility support.
  - Mobile Remote Spotlight toggle/touchpad, network reconnect handling, and session-expiration recovery (`src/remote-main.js`).
  - CSV/JSON analytics export and full workspace JSON backup export/import/clear in Settings.
- **E2E & Security Test Suite**: Playwright config (`playwright.config.mjs`), local E2E (`tests/e2e/app.spec.mjs`), optional live Supabase E2E (`tests/e2e/supabase-live.spec.mjs`), and security/preferences/rehearsal test suites.

### Changed
- **Bundle & Performance Optimization**: Lazy-loaded `pdfjs-dist` + worker, `@web-ppt/core`, `annotation-renderer.js`, presenter tools, and dashboard views, removing the 818 kB shared `annotations` chunk and eliminating Vite >500 kB chunk warnings.
- **IndexedDB Schema v4**: Upgraded non-destructively from v1–v3 to add `rehearsal_sessions` without deleting existing presentations.
- **Supabase Schema**: Added `profiles.preferences`, `ai_chats`, `rehearsal_sessions`, `analytics_sessions.voice_failed` & `navigation_history`, Data API grants, and `private.handle_new_user()` trigger.

## [2.0.0] - 2026-12-15
- Modularized frontend, added Node.js AI Copilot server, dual-window Presenter Console overlays, analytics, mobile remote prototype, and optional Supabase Cloud Mode.
