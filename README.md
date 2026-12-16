# SlidePilot AI v3.0

**SlidePilot AI v3.0** is a free, open-source-first presentation assistant that turns `.pptx` and `.pdf` slide decks into a complete presenter workstation—combining a **dual-window Presenter Console**, a **wireless Smartphone Remote Controller**, a **free-first AI Presentation Copilot**, **Presentation Rehearsal Mode**, **multilingual voice commands**, **live annotation tools**, and **presentation analytics**.

It is engineered around a **local-first philosophy**: every core presentation feature works offline with zero paid subscriptions or mandatory cloud keys, while **Supabase Cloud Mode** and free-tier cloud AI providers remain seamlessly supported as optional upgrades.

---

## Table of Contents

- [Key Capabilities](#key-capabilities)
- [Technology Stack](#technology-stack)
- [Quick Start (100% Free Local Mode)](#quick-start-100-free-local-mode)
- [Modes: Local vs. Supabase Cloud](#modes-local-vs-supabase-cloud)
- [Free-First AI Provider Pipeline](#free-first-ai-provider-pipeline)
- [Smartphone Remote Control](#smartphone-remote-control)
- [Architecture & Project Layout](#architecture--project-layout)
- [Security Highlights](#security-highlights)
- [Available Scripts & Testing](#available-scripts--testing)
- [Environment Configuration](#environment-configuration)
- [Troubleshooting](#troubleshooting)
- [Documentation Index](#documentation-index)

---

## Key Capabilities

### 1. Dual-Window Presenter Console & Projector (`index.html` + `present.html`)
- **Synchronized Dual Windows:** Automatic secondary-monitor placement via Window Management API with clean `postMessage` fallback and safe close handling.
- **Private Presenter View:** Current and next slide previews, private speaker notes, slide bookmarks, live presentation timer, slide timer, progress indicators, and searchable thumbnail grid.
- **Interactive On-Slide Tools:** Smooth **Laser Pointer**, **Digital Pen**, **Highlighter**, **Eraser**, **Spotlight**, **Zoom & Pan**, and instant **Black Screen / White Screen / Pause** overlays—synchronized live to the projector window without exposing presenter notes or AI chat.

### 2. Wireless Smartphone Remote Control (`remote.html`)
- **Zero App Install:** Runs directly in Android Chrome, iPhone Safari, iPadOS, and desktop browsers.
- **Secure Pairing & Multi-Device Management:** Cryptographically random single-use **6-digit pairing codes** (5-minute expiration), scannable **QR code** SVG, presenter **Approve / Reject** workflow, per-device disconnect, and instant session revocation.
- **Real-Time Bidirectional Sync:** Powered by a pure-Node RFC 6455 **WebSocket relay** (`/ws/remote`) with automatic HTTP fallback, heartbeats, reconnection, and command deduplication.
- **Full Mobile Console:** Large one-handed controls (**First**, **Prev**, **Next**, **Last**, **Jump to Slide**), swipe left/right navigation, live current/next slide previews, private speaker notes, timer, Screen Wake Lock, haptic feedback, and a touch pad for live **Laser**, **Pen**, **Highlighter**, **Eraser**, **Black/White Screen**, and **Pause/Resume**.
- See [REMOTE_CONTROL_GUIDE.md](REMOTE_CONTROL_GUIDE.md) for Wi-Fi setup, security details, and optional HTTPS/WSS **Internet Mode**.

### 3. Free-First AI Copilot & Speaker Notes Generator
- **11 Copilot Actions:** *Ask AI*, *Explain Slide*, *Summarize Slide*, *Explain Diagram* (uses vision only on multimodal models—never claims diagram vision when only text was extracted), *Generate Key Points*, *Presentation Summary*, *Find Information*, *Simple English*, *Generate Questions*, *Generate Answers*, and *Related Topics*.
- **Context-Aware Retrieval:** Uses lightweight BM25 slide retrieval plus current/surrounding slide context and speaker notes instead of overflowing model context windows.
- **Streaming Chat UI:** Server-Sent Events (SSE) streaming, copy/regenerate actions, per-deck chat history, model/provider visibility, and clear fallback disclosures.
- **Speaker Notes Generator:** Generates 7 styles (*short*, *detailed*, *simple*, *technical*, *examples*, *questions*, *transitions*) with manual editing, saving, reading aloud, and `.txt` export.

### 4. Presentation Rehearsal Mode
- **Practice Before Going Live:** Step slide-by-slide with a live speaking timer, browser `SpeechRecognition` transcription (plus manual transcript editing), extracted slide concept coverage checks, and missing key-point detection.
- **Offline-Ready Reports:** Tracks genuine practice durations, slides practised, average time per slide, covered vs. missing concepts, and optional AI coaching—without fabricated pronunciation, confidence, or emotion scores.

### 5. Multilingual Voice Assistant
- Fast local regex command parser (`src/modules/command-nlp.js`) paired with optional AI intent classification across **English (India)** (`en-IN`), **English (US)** (`en-US`), **Hindi** (`hi-IN`), and **Bengali** (`bn-IN`).
- Supports navigation, semantic slide search, zoom/pan, pause/resume/end, AI explanations, speaker notes generation, laser/pen/spotlight/clear tools, spoken confirmations (`SpeechSynthesis`), push-to-talk, and modular wake-word gating.

### 6. Centralized Preferences, Performance & Analytics
- **Centralized Preferences (`src/services/preferences-service.js`):** Manages dark/light/system theme, voice language & TTS rate, AI defaults, presentation controls, and reduced-motion accessibility—with automatic migration of legacy `localStorage` keys (`slidepilot-theme`, `slidepilot-voice-lang`, `slidepilot-voice-tts`, `slidepilot-wake-word`) and timestamp-guarded Supabase sync.
- **Lazy-Loaded Performance:** Dynamic imports split `pdfjs-dist`, `@web-ppt/core`, annotation tools, AI Copilot, analytics SVG charts, rehearsal mode, and the smartphone remote modal so Vite builds cleanly with zero >500 kB main chunk warnings (see [PERFORMANCE.md](PERFORMANCE.md)).
- **Genuine Analytics:** Tracks live & rehearsal session metrics, average slide durations, most visited slides, and voice command success/failure rates, with CSV and JSON report export.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Vanilla ES Modules, HTML5, CSS3, Vite 8, `lucide` icons, `qrcode` |
| **Slide Rendering** | `@web-ppt/core` (`.pptx`), `pdfjs-dist` (`.pdf` + Web Worker, lazy-loaded) |
| **Backend API & Relay** | Node.js built-in `node:http`, `node:crypto`, `node:os`, pure-Node RFC 6455 WebSocket server (`/ws/remote`) |
| **Local Storage & Auth** | IndexedDB (`v4` per-user isolation), `localStorage` PBKDF2-SHA256 local accounts, JSON backup/restore |
| **Optional Cloud** | Supabase Free Tier (Auth, PostgreSQL + RLS, Storage bucket `presentations`) |
| **AI Providers (Free-First)** | Ollama (local), Google Gemini (free tier), Groq (free tier), OpenRouter (`:free` models only), Local BM25 fallback |
| **Testing** | Node.js built-in test runner (`node --test`) + Playwright E2E (`@playwright/test`) |

---

## Quick Start (100% Free Local Mode)

### Prerequisites
- **Node.js 22+** and **npm**
- *(Optional)* **Ollama** installed locally if you want offline LLM inference without any cloud API keys

### 1. Install Dependencies
```bash
npm install
```

### 2. Create Environment File (Optional for Local Mode)
```bash
cp .env.example .env
```
You can leave all API keys and Supabase variables blank in `.env` and still run Presenter View, PDF/PPTX rendering, Rehearsal Mode, Local Voice Commands, Analytics, Local Extractive AI fallback, and Local Wi-Fi Smartphone Remote Control.

### 3. Start Development Server (Backend `:8787` + Vite `:5173`)
```bash
npm run dev
```
Open **`http://127.0.0.1:5173`** in Chrome or Edge.

### 4. Production Build & Preview
```bash
npm run build
npm run preview
```
> For full step-by-step setup of Ollama, Gemini, Groq, OpenRouter, and Supabase Free Tier, see [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md).

---

## Modes: Local vs. Supabase Cloud

| Capability | Local Mode (Default) | Cloud Mode (Optional Supabase) |
|---|---|---|
| **Authentication** | Local PBKDF2-SHA256 accounts (120k iterations) | Supabase Auth (Email/Password + Google OAuth) |
| **Presentations & Files** | IndexedDB (`slidepilot-presentations` v4, per-account) | Supabase PostgreSQL + Storage (`presentations` bucket + RLS) |
| **Notes, Chats, Rehearsals & Analytics** | Per-account IndexedDB stores + JSON export/import | Synced with authenticated user's Supabase tables |
| **Preferences** | Browser `localStorage` | Local + synchronized with Supabase `profiles` table |
| **Offline Operation** | 100% offline | Falls back cleanly / switches back to Local Mode anytime |

- Existing presentation files are never deleted when switching modes or importing backups.
- Supabase database schema and RLS policies live in [server/schema/supabase-schema.sql](server/schema/supabase-schema.sql).

---

## Free-First AI Provider Pipeline

All AI requests route through the Node backend (`server/index.js`) so API keys never appear in browser bundles. Provider fallback runs strictly across configured free/open-source tiers:

```text
Ollama (Local Open-Source)
   ↓
Google Gemini (Free Tier, Multimodal)
   ↓
Groq (Free Developer Tier)
   ↓
OpenRouter (Strictly ":free" / "openrouter/free" only — paid models rejected)
   ↓
Local Rule-Based & BM25 Extractive Fallback
```

- Users can customize `AI_PROVIDER_PRIORITY` in `.env` or **Settings → AI Preferences**.
- **No silent upgrade to paid models:** `OpenRouterProvider` validates model IDs and rejects non-`:free` paid models automatically.

---

## Smartphone Remote Control

1. Start a presentation and open the **Presenter Console** (`Present ▶`).
2. Click **Connect Smartphone** in the top toolbar (`#pcRemoteBtn`).
3. Keep your phone on the **same Wi-Fi network** as your laptop, scan the **QR code** (or open `http://<laptop-ip>:5173/remote`), enter the **6-digit pairing code**, and click **Approve** on the laptop.
4. Control slides, laser pointer, digital pen, highlighter, eraser, black/white screen, and pause state in real time while reading private speaker notes and slide previews on your phone.

> **Security Note:** Local Wi-Fi Mode communicates over unencrypted HTTP/WS on your local LAN—use trusted private Wi-Fi networks. For cross-network control over the internet, deploy `server/index.js` behind an HTTPS/WSS reverse proxy and configure **Internet Mode** (`https://...`) as detailed in [REMOTE_CONTROL_GUIDE.md](REMOTE_CONTROL_GUIDE.md).

---

## Architecture & Project Layout

```text
├── index.html                    # Main dashboard & Presenter Console entry
├── present.html                  # Dual-window Projector display entry
├── remote.html                   # Responsive Smartphone Remote Controller entry
├── vite.config.js                # Multi-entry Vite config, /api & /ws proxies, manualChunks
├── playwright.config.mjs         # Playwright desktop & mobile E2E config
├── scripts/dev.mjs               # Launches Node API/WS server + Vite dev server concurrently
├── server/
│   ├── index.js                  # Native node:http API server (port 8787) + /remote static hosting
│   ├── config.js                 # Environment config, LAN flags, rate limits, security flags
│   ├── ws/remote-ws.js           # Pure-Node RFC 6455 WebSocket relay (/ws/remote)
│   ├── middleware/
│   │   ├── auth.js               # Supabase Bearer JWT verification & loopback boundary check
│   │   ├── rate-limit.js         # Sliding-window HTTP 429 rate limiter
│   │   └── validation.js         # CORS LAN check, JSON body limits, input & error sanitization
│   ├── providers/                # Ollama, Gemini, Groq, OpenRouter (:free), fallback registry
│   ├── prompts/                  # Copilot, speaker notes, rehearsal feedback prompt builders
│   ├── services/remote-session-service.js  # Single-use pairing, multi-device auth, command allowlist
│   ├── schema/supabase-schema.sql          # Postgres tables, triggers, Storage & RLS policies
│   └── utils/network.js          # LAN IPv4 discovery & origin allowlist helpers
├── src/
│   ├── main.js                   # App controller, router, presenter orchestration
│   ├── present-main.js           # Projector window renderer, annotations, blank screens
│   ├── remote-main.js            # Smartphone remote controller, QR scan, swipe/touchpad
│   ├── components/               # Dashboard, Library, AI Chat, Rehearsal, Analytics, Settings,
│   │                             # Presenter Console, Remote Connect Modal, Voice Settings, Help
│   ├── modules/                  # Annotations, Laser, Spotlight, Rehearsal, Voice & NLP,
│   │                             # Analytics, File Manager, Presentation Manager, AI Assistant
│   ├── services/                 # Auth, IndexedDB/Supabase Storage, Preferences, AI, Speech,
│   │                             # Presentation extraction, Remote WebSocket/HTTP transport
│   └── styles/                   # Base, Main, Present, and Remote stylesheets
└── tests/
    ├── unit/                     # NLP, auth, IndexedDB isolation/migration, preferences, rehearsal, etc.
    ├── integration/              # API server, JWT security, WebSocket remote control, postMessage bridge
    └── e2e/                      # Playwright Local Mode, Desktop+Phone Remote, and Live Supabase E2E
```

---

## Security Highlights

- **Server-Side JWT Verification:** All `/api/ai/*`, `/api/remote/network`, and `/api/remote/sessions` requests supplying a Bearer token are verified server-side via Supabase `auth.getUser(token)`. Unauthenticated non-loopback requests are rejected (`401 AUTH_REQUIRED`). Setting `REQUIRE_API_AUTH=true` enforces strict Bearer JWT authentication even on localhost.
- **No Frontend Secrets:** Provider API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) stay exclusively on the Node server (`server/`).
- **Remote Pairing Security:** Pairing codes are cryptographically random, single-use, 5-minute TTL, rate-limited on failure (`429`), require presenter approval, issue separate host/remote 256-bit Bearer tokens passed in WebSocket `AUTH` payloads (never URLs), and enforce strict command allowlists and `[0, 1]` coordinate bounds.
- Full architecture details: [SECURITY.md](SECURITY.md).

---

## Available Scripts & Testing

| Command | Purpose |
|---|---|
| `npm run dev` | Starts Node API/WebSocket server (`:8787`) and Vite dev server (`:5173`, LAN-enabled) |
| `npm run server` | Starts only the Node API & WebSocket server |
| `npm run dev:vite` | Starts Vite strictly bound to `127.0.0.1` |
| `npm run build` | Builds optimized multi-entry production assets into `dist/` |
| `npm run preview` | Previews `dist/` build with `/api` and `/ws` proxies |
| `npm test` | Runs all Node unit & integration tests (`tests/unit/*.test.mjs`, `tests/integration/*.test.mjs`) |
| `npm run test:unit` | Runs unit tests only |
| `npm run test:integration` | Runs backend API, JWT security, WebSocket remote, and postMessage tests |
| `npm run test:e2e:local` | Runs Playwright E2E for Local Mode & Smartphone Remote (`app.spec.mjs`, `remote.spec.mjs`) |
| `npm run test:e2e:cloud` | Runs live Supabase Auth E2E (`supabase-live.spec.mjs`; skips cleanly if `E2E_*` vars are unset) |
| `npm run test:e2e` | Runs the complete Playwright E2E suite |

See [TESTING.md](TESTING.md) for configuring live Supabase E2E environment variables.

---

## Environment Configuration

Copy `.env.example` to `.env`. Common variables:

| Variable | Default | Description |
|---|---|---|
| `API_HOST` / `API_PORT` | `0.0.0.0` / `8787` | API & WebSocket bind address (`127.0.0.1` if `REMOTE_LAN_ENABLED=false`) |
| `VITE_PORT` | `5173` | Vite dev server port |
| `REMOTE_LAN_ENABLED` | `true` | Enables local Wi-Fi smartphone remote binding & LAN origin allowlisting |
| `REMOTE_PUBLIC_URL` | *(empty)* | Optional `https://` backend origin for Internet Mode |
| `REQUIRE_API_AUTH` | `false` | Set `true` to require verified Supabase JWTs even on localhost loopback requests |
| `AI_PROVIDER_PRIORITY` | `ollama,gemini,groq,openrouter` | Ordered free-provider fallback chain |
| `OLLAMA_ENABLED` / `OLLAMA_MODEL` | `false` / `llama3.2` | Local Ollama inference settings |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | *(empty)* / `gemini-2.5-flash` | Optional free-tier Google Gemini API |
| `GROQ_API_KEY` / `GROQ_MODEL` | *(empty)* / `llama-3.3-70b-versatile` | Optional free-tier Groq API |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | *(empty)* / `openrouter/free` | Optional OpenRouter `:free` models |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | *(empty)* | Optional Supabase Free Tier URL & publishable/anon key |

---

## Troubleshooting

- **Smartphone can't open the remote URL:** Ensure the laptop and phone are on the same private Wi-Fi network (not Guest/Campus AP-isolated Wi-Fi or cellular data), and allow Node.js on Private networks in Windows Defender Firewall for ports `5173` and `8787`.
- **AI Copilot reports no provider configured:** Enable local **Ollama** (`OLLAMA_ENABLED=true`) or add a free Gemini/Groq/OpenRouter key to `.env` and restart `npm run dev`, or continue using the offline local extractive fallback.
- **Speaker / mic commands not working:** Speech recognition (`SpeechRecognition`) works best in Chromium/Edge/Chrome over `localhost` or `https://` with microphone permissions granted; text fallback and manual rehearsal transcript editing remain available everywhere.

---

## Documentation Index

- [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md) — Step-by-step free setup for Local Mode, Ollama, Gemini, Groq, OpenRouter, Supabase, and production hosting
- [REMOTE_CONTROL_GUIDE.md](REMOTE_CONTROL_GUIDE.md) — Smartphone QR/6-digit pairing, Local Wi-Fi vs. Internet Mode, security, and firewall fixes
- [SECURITY.md](SECURITY.md) — JWT validation, rate limits, CORS allowlists, RLS, and local/cloud trust boundaries
- [PERFORMANCE.md](PERFORMANCE.md) — Code splitting, lazy-loaded PDF/annotation modules, and Vite bundle metrics
- [PREFERENCES.md](PREFERENCES.md) — Centralized preferences schema, legacy key migration, and Cloud sync behavior
- [NLP_ARCHITECTURE.md](NLP_ARCHITECTURE.md) — Hybrid Natural Language Understanding pipeline, intents, and multilingual engine
- [CONVERSATION_ENGINE.md](CONVERSATION_ENGINE.md) — Context memory, reference resolution, confidence gates, and safety validation
- [NLP_TESTING.md](NLP_TESTING.md) — 119-utterance multilingual NLU benchmark results and limitations
- [TESTING.md](TESTING.md) — Unit, integration, local E2E, and live Supabase E2E test instructions
- [CHANGELOG.md](CHANGELOG.md) — Release history for SlidePilot AI v3.0.0
- [QUALITY_AUDIT.md](QUALITY_AUDIT.md) — Audit summary and honest feature/limitation disclosures
