# SlidePilot AI v3.0 — Free & Open-Source Presentation Assistant

SlidePilot AI v3.0 combines **Microsoft PowerPoint Presenter View**, a **free-first AI Presentation Copilot** (`Ollama -> Gemini -> Groq -> OpenRouter -> Local Extractive Fallback`), **Presentation Rehearsal Mode**, **multilingual voice control**, **real-time annotation & laser tools**, **session analytics**, and a **paired mobile remote controller** in a local-first web application with optional **Supabase Cloud Mode**.

## Key Features

- **Local-First by Default + Optional Supabase Cloud:** Runs 100% locally in IndexedDB with local PBKDF2 authentication, JSON workspace backup/restore, and zero required cloud keys; optionally syncs auth, preferences, decks, notes, AI chats, analytics, and rehearsals to Supabase (see [supabase-schema.sql](server/schema/supabase-schema.sql)).
- **Presentation Rehearsal Mode:** Slide-by-slide practice timer, browser speech transcription (`SpeechRecognition`) + manual transcript editor, extracted key-concept coverage vs missing concepts, and optional AI coaching suggestions.
- **Smart Presenter View & Projector Mode:** Dual-window presentation (`index.html` + `present.html`) with automatic secondary display placement, slide bookmarks, live current & next slide previews, timers, target alerts, searchable thumbnail grid, laser pointer, digital pen, and spotlight mode.
- **Free-First AI Copilot & Speaker Notes:** Server-secured `/api/ai/*` endpoints with configurable provider fallback (`Ollama` free local → `Gemini` free tier → `Groq` free tier → `OpenRouter` `:free` only → local BM25 extractive fallback), 11 Copilot actions, Regenerate response, 7 speaker note styles, and `.txt` export.
- **Advanced Voice Control:** Fast local regex NLP (`src/modules/command-nlp.js`) + AI intent fallback across `en-IN`, `en-US`, `hi-IN`, and `bn-IN`, spoken confirmations, annotation voice commands, and modular wake-word gating.
- **Secured Backend & Mobile Remote:** Supabase JWT verification (`server/middleware/auth.js`), sliding-window rate limiting, CORS & payload validation, and a mobile remote controller (`/remote.html`) with laser & spotlight touchpad, auto-reconnect, and 6-digit pairing.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment (optional for Local Mode):**
   ```bash
   cp .env.example .env
   ```
   See [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md) for configuring free local **Ollama** or optional free-tier **Gemini**, **Groq**, **OpenRouter**, and **Supabase**.

3. **Run in development (API server + Vite):**
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:5173`.

4. **Tests & production build:**
   ```bash
   npm test
   npm run test:e2e:local
   npm run build
   ```

## Documentation

- [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md) — Free local & cloud setup instructions
- [SECURITY.md](SECURITY.md) — JWT verification, rate limiting, CORS, and RLS architecture
- [PERFORMANCE.md](PERFORMANCE.md) — Code splitting and before/after Vite bundle measurements
- [PREFERENCES.md](PREFERENCES.md) — Centralized preferences schema, migration, and sync rules
- [TESTING.md](TESTING.md) — Unit, integration, local E2E, and live Supabase E2E testing
- [CHANGELOG.md](CHANGELOG.md) — Release history for v3.0.0
- [QUALITY_AUDIT.md](QUALITY_AUDIT.md) — Verification summary and known boundaries
