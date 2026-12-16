<div align="center">
  <img src="slidepilotai-logo.svg" alt="SlidePilot AI Logo" width="84" height="84" />
  <h1>SlidePilot AI v3.0</h1>
  <p>
    <strong>Local-first, free-first AI Presentation Workstation, Dual-Window Presenter Console, Wireless Smartphone Remote &amp; Multilingual Voice Copilot</strong>
  </p>

  <p>
    <a href="https://slidepilotai-git-main-web-walla.vercel.app/" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/Live%20Demo-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo on Vercel" />
    </a>
    <img src="https://img.shields.io/badge/Version-3.0.0-7C83FF?style=for-the-badge" alt="Version 3.0.0" />
    <img src="https://img.shields.io/badge/Node.js-22%2B-22C55E?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/Vite-8-38BDF8?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Privacy-Local--First-F59E0B?style=for-the-badge" alt="Local-First Privacy" />
  </p>

  <p>
    <a href="https://slidepilotai-git-main-web-walla.vercel.app/"><strong>🚀 Open Live App</strong></a> ·
    <a href="#live-deployment-vercel">Vercel Deployment</a> ·
    <a href="#quick-start-local-development">Quick Start</a> ·
    <a href="#smartphone-remote-control">Smartphone Remote</a> ·
    <a href="#documentation-index">Docs</a>
  </p>
</div>

---

**SlidePilot AI v3.0** turns `.pptx` and `.pdf` slide decks into a complete presenter workstation—combining a **dual-window Presenter Console & Projector**, a **wireless Smartphone Remote Controller** (no app install required), a **free-first AI Presentation Copilot**, **Presentation Rehearsal Mode**, **hybrid multilingual voice & text NLU**, **live annotation tools**, and **presentation analytics**.

Engineered around a **local-first philosophy**, core presentation features work **100% offline** in your browser with zero paid subscriptions or mandatory cloud keys, while **Supabase Cloud Mode** and **free-tier AI providers** (Ollama, Gemini, Groq, OpenRouter `:free`) plug in seamlessly as optional upgrades.

---

## Table of Contents

- [Live Deployment (Vercel)](#live-deployment-vercel)
- [Key Capabilities](#key-capabilities)
- [Technology Stack](#technology-stack)
- [Quick Start (Local Development)](#quick-start-local-development)
- [Modes: Local Mode vs. Supabase Cloud](#modes-local-mode-vs-supabase-cloud)
- [Free-First AI Provider Pipeline](#free-first-ai-provider-pipeline)
- [Smartphone Remote Control](#smartphone-remote-control)
- [Architecture & Project Layout](#architecture--project-layout)
- [Security Highlights](#security-highlights)
- [Environment Configuration](#environment-configuration)
- [Available Scripts & Testing](#available-scripts--testing)
- [Troubleshooting](#troubleshooting)
- [Documentation Index](#documentation-index)

---

## Live Deployment (Vercel)

> **Live URL:** [https://slidepilotai-git-main-web-walla.vercel.app/](https://slidepilotai-git-main-web-walla.vercel.app/)

### What Works Out of the Box on Static Vercel Hosting
Because SlidePilot AI is local-first, deploying the Vite build (`dist/`) to Vercel gives you an instant browser workstation with:
- **Client-Side Slide Rendering:** Upload and present `.pptx` (`@web-ppt/core`) and `.pdf` (`pdfjs-dist` + Web Worker) decks directly in the browser.
- **Dual-Window Presenter Console & Projector:** Synchronized presenter view (`index.html`) and projector window (`present.html`) with speaker notes, timers, bookmarks, laser pointer, pen, highlighter, spotlight, zoom/pan, and blank-screen overlays.
- **Local Accounts & Storage:** Browser PBKDF2-SHA256 authentication and per-account IndexedDB (`v4`) storage + JSON backup export/import.
- **Presentation Rehearsal Mode & Analytics:** Slide-by-slide practice timer, live `SpeechRecognition` transcript capture, key-concept coverage analysis, and CSV/JSON analytics export.
- **Offline NLU & Local Extractive AI Fallback:** Multilingual voice/text commands (`en-IN`, `en-US`, `hi`, `bn`, Hinglish, Bengali-English) and local BM25 slide retrieval (`src/modules/local-ai-fallback.js`).
- **Optional Supabase Cloud Mode:** Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables to sync decks, notes, chats, preferences, and analytics across devices.

### Enabling Live Server AI & Smartphone Remote with Vercel
Static Vercel hosting serves the frontend assets (`index.html`, `present.html`, `remote.html`). Features that require a persistent server or private API keys—specifically **server-proxied LLMs** (`/api/ai/*`) and the **WebSocket Smartphone Remote relay** (`/ws/remote`)—run on the included Node.js server (`server/index.js`):
1. Run `npm run dev` locally for full-stack AI + Local Wi-Fi Smartphone Remote, **or**
2. Deploy `server/index.js` on a Node/WebSocket-capable host (e.g., Render, Fly.io, Railway) and connect via **Internet Mode (`https://...`)** in the **Connect Smartphone** dialog.

### Vercel Build Configuration
| Setting | Value |
|---|---|
| **Framework Preset** | Vite |
| **Build Command** | `npm run build` |
| **Output Directory** | `dist` |
| **Node.js Version** | `22.x` |
| **Optional Env Vars** | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_STORAGE_BUCKET` |

> **Note on Vercel Preview URLs:** `*-git-main-*.vercel.app` branch URLs may prompt external visitors to sign in if **Vercel Deployment Protection** is enabled on your Vercel project. To allow public access without a Vercel login, disable Deployment Protection for previews or share your primary production `.vercel.app` / custom domain.

---

## Key Capabilities

### 1. Dual-Window Presenter Console & Projector (`index.html` + `present.html`)
- **Synchronized Dual Windows:** Automatic secondary-monitor placement via the Window Management API with a `window.location.origin`-verified `postMessage` bridge and clean close handling.
- **Private Presenter View:** Current and next slide previews, private speaker notes, slide bookmarks (`B` key & chips), live presentation timer, slide timer, progress bar, and searchable thumbnail grid.
- **Interactive On-Slide Tools:** Smooth **Laser Pointer**, **Digital Pen**, **Highlighter**, **Eraser**, **Spotlight**, **Zoom & Pan**, and instant **Black Screen / White Screen / Pause** overlays—synced live to the projector without exposing speaker notes or AI chat.

### 2. Wireless Smartphone Remote Control (`remote.html`)
- **Zero App Install:** Runs directly in Android Chrome, iPhone Safari, iPadOS, and desktop browsers.
- **Secure Pairing & Multi-Device Management:** Cryptographically random single-use **6-digit pairing codes** (5-minute TTL), scannable **QR code** SVG, presenter **Approve / Reject** workflow, per-device disconnect, and instant token revocation.
- **Real-Time Bidirectional Sync:** Powered by a pure-Node RFC 6455 **WebSocket relay** (`/ws/remote`) with automatic HTTP polling fallback, heartbeats, reconnection, and command deduplication.
- **Full Mobile Console:** Large one-handed controls (**First**, **Prev**, **Next**, **Last**, **Jump to Slide**), swipe left/right navigation, live current/next slide previews, private speaker notes, timer, Screen Wake Lock, haptic feedback, and a touchpad for live **Laser**, **Pen**, **Highlighter**, **Eraser**, **Spotlight**, **Black/White Screen**, and **Pause/Resume**.

### 3. Free-First AI Copilot & Speaker Notes Generator
- **11 Copilot Actions:** *Ask AI*, *Explain Slide*, *Summarize Slide*, *Explain Diagram* (uses vision only on multimodal models—never claims diagram vision when only text was extracted), *Generate Key Points*, *Presentation Summary*, *Find Information*, *Simple English*, *Generate Questions*, *Generate Answers*, and *Related Topics*.
- **Context-Aware Retrieval:** Uses lightweight BM25 slide retrieval plus current/surrounding slide context and speaker notes instead of overflowing model context windows.
- **Streaming Chat UI:** Server-Sent Events (SSE) streaming, copy/regenerate actions, per-deck chat history, model/provider visibility, and clear fallback disclosures.
- **Speaker Notes Generator:** Generates 7 styles (*short*, *detailed*, *simple*, *technical*, *examples*, *questions*, *transitions*) with manual editing, saving, read-aloud TTS, and `.txt` export.

### 4. Presentation Rehearsal Mode
- **Practice Before Going Live:** Step slide-by-slide with a live speaking timer, browser `SpeechRecognition` transcription (plus manual transcript editing), extracted slide concept coverage checks, and missing key-point detection.
- **Honest Offline Metrics:** Tracks genuine practice durations, slides practised, average time per slide, covered vs. missing concepts, and optional AI coaching—without fabricated pronunciation, confidence, or emotion scores.

### 5. Hybrid Multilingual Voice & Text NLU
- Shared hybrid pipeline (`src/services/nlu/nlu-engine.js`) pairing fast local NLU (`src/modules/command-nlp.js`, `src/services/nlu/intent-classifier.js`) with optional AI intent classification (`/api/ai/intent`).
- Supports **English (India)** (`en-IN`), **English (US)** (`en-US`), **Hindi** (`hi`), **Bengali** (`bn`), **Hinglish**, and **Bengali-English** across navigation, semantic slide search, zoom/pan, pause/resume/end, AI explanations, speaker notes generation, laser/pen/spotlight/clear tools, spoken confirmations (`SpeechSynthesis`), push-to-talk, and wake-word gating.

### 6. Centralized Preferences, Performance & Analytics
- **Centralized Preferences (`src/services/preferences-service.js`):** Manages dark/light/system theme, voice language & TTS rate, AI defaults, presentation controls, and `.reduced-motion` accessibility—with legacy `localStorage` key migration and timestamp-guarded Supabase sync.
- **Lazy-Loaded Performance:** Dynamic imports split `pdfjs-dist`, `@web-ppt/core`, annotation tools, AI Copilot, rehearsal mode, and dashboard views so Vite builds cleanly with zero `>500 kB` chunk warnings (see [PERFORMANCE.md](PERFORMANCE.md)).
- **Presentation Analytics:** Tracks live and rehearsal session metrics, average slide durations, most visited slides, and voice command success/failure rates, with **CSV** and **JSON** report export.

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

## Quick Start (Local Development)

### Prerequisites
- **Node.js 22+** and **npm**
- *(Optional)* **Ollama** installed locally for offline LLM inference with zero cloud keys

### 1. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd SlidePilot_AI-main
npm install
```

### 2. Configure Environment (Optional for Local Mode)
```bash
cp .env.example .env
```
You can leave all API keys and Supabase variables blank in `.env` and still run Presenter View, `.pptx`/`.pdf` rendering, Rehearsal Mode, Local Voice Commands, Analytics, Local Extractive AI fallback, and Local Wi-Fi Smartphone Remote Control.

### 3. Start Full-Stack Development Server (Backend `:8787` + Vite `:5173`)
```bash
npm run dev
```
Open **`http://127.0.0.1:5173`** in Chrome or Edge.

### 4. Production Build & Preview
```bash
npm run build
npm run preview
```

> For step-by-step setup of Ollama, Gemini, Groq, OpenRouter, and Supabase Free Tier, see [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md).

---

## Modes: Local Mode vs. Supabase Cloud

| Capability | Local Mode (Default) | Cloud Mode (Optional Supabase) |
|---|---|---|
| **Authentication** | Local PBKDF2-SHA256 accounts (120k iterations) | Supabase Auth (Email/Password + Google OAuth) |
| **Presentations & Files** | IndexedDB (`slidepilot-presentations` v4, per-account) | Supabase PostgreSQL + Storage (`presentations` bucket + RLS) |
| **Notes, Chats, Rehearsals & Analytics** | Per-account IndexedDB stores + JSON export/import | Synced with authenticated user's Supabase tables |
| **Preferences** | Browser `localStorage` | Local + synchronized with Supabase `profiles` table |
| **Offline Operation** | 100% offline | Falls back cleanly / switches back to Local Mode anytime |

- Existing presentation files are never deleted when switching modes or importing backups.
- Supabase schema, triggers, Storage bucket, and RLS policies live in [server/schema/supabase-schema.sql](server/schema/supabase-schema.sql).

---

## Free-First AI Provider Pipeline

All AI requests route through the Node backend (`server/index.js`) so API keys never appear in frontend bundles. Provider fallback runs strictly across configured free/open-source tiers:

```text
Ollama (Local Open-Source)
   ↓
Google Gemini (Free Tier, Multimodal)
   ↓
Groq (Free Developer Tier)
   ↓
OpenRouter (Strictly ":free" / "openrouter/free" only — paid models rejected)
   ↓
Local Rule-Based & BM25 Extractive Fallback (100% Offline)
```

- Customize provider order via `AI_PROVIDER_PRIORITY` in `.env` or **Settings → AI Preferences**.
- **No silent upgrade to paid models:** `OpenRouterProvider` validates model IDs and rejects non-`:free` models automatically.

---

## Smartphone Remote Control

1. Start the full-stack server (`npm run dev`) and open the **Presenter Console** (`Present ▶`).
2. Click **Connect Smartphone** in the top toolbar (`#pcRemoteBtn`).
3. Keep your phone on the **same private Wi-Fi network** as your laptop, scan the **QR code** (or open `http://<laptop-ip>:5173/remote`), enter the **6-digit pairing code**, and click **Approve** on the laptop.
4. Control slides, laser pointer, digital pen, highlighter, eraser, spotlight, black/white screen, and pause state in real time while reading private speaker notes and slide previews on your phone.

> **Security Note:** Local Wi-Fi Mode uses HTTP/WS on your local LAN—use trusted private Wi-Fi networks only. For cross-network control over the internet, deploy `server/index.js` behind an HTTPS/WSS reverse proxy and configure **Internet Mode** (`https://...`) as detailed in [REMOTE_CONTROL_GUIDE.md](REMOTE_CONTROL_GUIDE.md).

---

## Architecture & Project Layout

```text
├── index.html                              # Main dashboard & Presenter Console entry
├── present.html                            # Dual-window Projector display entry
├── remote.html                             # Responsive Smartphone Remote Controller entry
├── slidepilotai-logo.svg                   # Application logo & favicon
├── vite.config.js                          # Multi-entry Vite config, /api & /ws proxies
├── playwright.config.mjs                   # Playwright desktop & mobile E2E config
├── scripts/dev.mjs                         # Launches Node API/WS server + Vite dev server concurrently
├── server/
│   ├── index.js                            # Native node:http API server (port 8787) + /remote hosting
│   ├── config.js                           # Environment config, LAN flags, rate limits, security flags
│   ├── ws/remote-ws.js                     # Pure-Node RFC 6455 WebSocket relay (/ws/remote)
│   ├── middleware/
│   │   ├── auth.js                         # Supabase Bearer JWT verification & loopback boundary check
│   │   ├── rate-limit.js                   # Sliding-window HTTP 429 rate limiter
│   │   └── validation.js                   # CORS LAN check, JSON body limits, input & error sanitization
│   ├── providers/                          # Ollama, Gemini, Groq, OpenRouter (:free), fallback registry
│   ├── prompts/                            # Copilot, speaker notes, rehearsal feedback prompt builders
│   ├── services/remote-session-service.js  # Single-use pairing, multi-device auth, command allowlist
│   ├── schema/supabase-schema.sql          # Postgres tables, triggers, Storage & RLS policies
│   └── utils/network.js                    # LAN IPv4 discovery & origin allowlist helpers
├── src/
│   ├── main.js                             # App controller, router, presenter orchestration
│   ├── present-main.js                     # Projector window renderer, annotations, blank screens
│   ├── remote-main.js                      # Smartphone remote controller, QR scan, swipe/touchpad
│   ├── components/                         # Dashboard, Library, AI Chat, Rehearsal, Analytics, Settings,
│   │                                       # Presenter Console, Remote Connect Modal, Voice Settings, Help
│   ├── modules/                            # Annotations, Laser, Spotlight, Rehearsal, Voice & NLP,
│   │                                       # Analytics, File Manager, Presentation Manager, AI Assistant
│   ├── services/                           # Auth, IndexedDB/Supabase Storage, Preferences, AI, Speech,
│   │                                       # NLU Engine, Presentation extraction, Remote transport
│   └── styles/                             # Design tokens, Base, Welcome, Dashboard, Presenter, Remote CSS
└── tests/
    ├── unit/                               # NLP, auth, IndexedDB isolation/migration, preferences, rehearsal
    ├── integration/                        # API server, JWT security, WebSocket remote, postMessage bridge
    └── e2e/                                # Playwright Local Mode, Desktop+Phone Remote, and Live Supabase E2E
```

---

## Security Highlights

- **Server-Side JWT Verification:** Protected `/api/ai/*`, `/api/remote/network`, and `/api/remote/sessions` routes verify Bearer tokens server-side via Supabase `auth.getUser(token)` and reject unauthenticated non-loopback requests (`401 AUTH_REQUIRED`). Setting `REQUIRE_API_AUTH=true` enforces JWT verification even on localhost.
- **No Frontend Secrets:** Provider API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) and any Supabase service-role keys never ship in `VITE_*` variables or client bundles.
- **Remote Pairing Security:** Pairing codes are cryptographically random (`crypto.randomInt`), single-use, 5-minute TTL, rate-limited on failure (`429`), require presenter approval, issue separate 256-bit host/remote tokens passed in WebSocket `AUTH` payloads (never URLs), and enforce strict command allowlists and `[0, 1]` coordinate bounds.
- Full security architecture: [SECURITY.md](SECURITY.md).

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
| `npm run test:integration` | Runs backend API, JWT security, WebSocket remote, and `postMessage` bridge tests |
| `npm run test:e2e:local` | Runs Playwright E2E for Local Mode & Smartphone Remote (`app.spec.mjs`, `remote.spec.mjs`) |
| `npm run test:e2e:cloud` | Runs live Supabase Auth E2E (`supabase-live.spec.mjs`; skips cleanly if `E2E_*` vars are unset) |
| `npm run test:e2e` | Runs the complete Playwright E2E suite |

See [TESTING.md](TESTING.md) for configuring live Supabase E2E environment variables.

---

## Troubleshooting

- **Live Vercel link asks for Vercel login:** Preview branch URLs (`*-git-main-*.vercel.app`) can be gated by Vercel Deployment Protection. Disable Deployment Protection in Vercel Project Settings or use your public production URL.
- **Smartphone can't open the remote URL:** Ensure your laptop and phone are on the same private Wi-Fi network (not Guest/Campus AP-isolated Wi-Fi or cellular data), and allow Node.js on Private networks in Windows Defender Firewall for ports `5173` and `8787`.
- **AI Copilot uses local extractive fallback:** When running static-only on Vercel without a backend, or when no keys are configured locally, SlidePilot uses the offline BM25 extractive fallback. To use live LLMs locally, enable **Ollama** (`OLLAMA_ENABLED=true`) or add a free Gemini/Groq/OpenRouter key to `.env` and restart `npm run dev`.
- **Voice commands / microphone not working:** `SpeechRecognition` works best in Chromium/Chrome/Edge over `https://` (like Vercel) or `localhost` with microphone permission granted; text command input and manual rehearsal transcript editing work everywhere.

---

## Documentation Index

- [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md) — Step-by-step free setup for Local Mode, Ollama, Gemini, Groq, OpenRouter, Supabase, and hosting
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
