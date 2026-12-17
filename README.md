<div align="center">
  <img src="slidepilotai-logo.svg" alt="SlidePilot AI Logo" width="92" height="92" />
  <h1>SlidePilot AI v3.0</h1>
  <p>
    <strong>Local-First, Free-First AI Presentation Workstation, Dual-Window Presenter Console, Wireless Smartphone Remote &amp; Multilingual Voice Copilot</strong>
  </p>

  <p>
    <a href="https://slidepilotai-git-main-web-walla.vercel.app/" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/Live%20App-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Live App on Vercel" />
    </a>
    <a href="https://slidepilot-ai.onrender.com/" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/Remote%20%26%20AI%20Relay-Render-46E3B7?style=for-the-badge&logo=render&logoColor=070B18" alt="Backend Relay on Render" />
    </a>
    <img src="https://img.shields.io/badge/Version-3.0.0-7C83FF?style=for-the-badge" alt="Version 3.0.0" />
    <img src="https://img.shields.io/badge/Node.js-22%2B-22C55E?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/Vite-8-38BDF8?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8" />
    <img src="https://img.shields.io/badge/Privacy-Local--First-F59E0B?style=for-the-badge" alt="Local-First Privacy" />
  </p>

  <p>
    <a href="https://slidepilotai-git-main-web-walla.vercel.app/"><strong>🚀 Launch Web App</strong></a> ·
    <a href="https://slidepilot-ai.onrender.com/remote"><strong>📱 Smartphone Remote</strong></a> ·
    <a href="#quick-start-local-development">Quick Start</a> ·
    <a href="#cloud-deployment-vercel--render">Vercel + Render Deploy</a> ·
    <a href="#smartphone-remote-control">Remote Control</a> ·
    <a href="#documentation-index">Docs</a>
  </p>
</div>

---

**SlidePilot AI v3.0** transforms `.pptx` and `.pdf` slide decks into a complete, presenter-grade delivery workstation—combining a **dual-window Presenter Console & Projector**, a **zero-install Smartphone Remote Controller** (supporting both **Local Wi-Fi** and **HTTPS Internet Mode**), a **free-first AI Presentation Copilot**, **Presentation Rehearsal Mode**, **hybrid multilingual voice & text NLU**, **live on-slide annotations**, and **session analytics**.

Built around a **local-first philosophy**, core presentation, storage, rehearsal, and offline NLU features run **100% locally in your browser** with zero mandatory cloud keys or paid subscriptions, while **Supabase Cloud Sync**, **free-tier AI providers** (Ollama, Gemini, Groq, OpenRouter `:free`), and a **Node.js WebSocket relay** plug in seamlessly.

---

## Table of Contents

- [Live Deployments](#live-deployments)
- [At a Glance](#at-a-glance)
- [System Architecture](#system-architecture)
- [Key Capabilities](#key-capabilities)
- [Quick Start (Local Development)](#quick-start-local-development)
- [Cloud Deployment (Vercel + Render)](#cloud-deployment-vercel--render)
- [Modes: Local Mode vs. Supabase Cloud](#modes-local-mode-vs-supabase-cloud)
- [Free-First AI Provider Pipeline](#free-first-ai-provider-pipeline)
- [Smartphone Remote Control](#smartphone-remote-control)
- [Project Layout](#project-layout)
- [Security Highlights](#security-highlights)
- [Environment Configuration](#environment-configuration)
- [Available Scripts & Testing](#available-scripts--testing)
- [Troubleshooting](#troubleshooting)
- [Documentation Index](#documentation-index)

---

## Live Deployments

| Service | Purpose | URL |
|---|---|---|
| **Frontend Web App (Vercel)** | Presenter Dashboard, Slide Library, Projector Window, Rehearsal & Remote UI | [slidepilotai-git-main-web-walla.vercel.app](https://slidepilotai-git-main-web-walla.vercel.app/) |
| **API & WebSocket Relay (Render)** | Internet Mode Smartphone Remote (`/ws/remote`, `/remote`) & Server AI Proxy (`/api/ai/*`) | [slidepilot-ai.onrender.com](https://slidepilot-ai.onrender.com/) |
| **Backend Health Check** | Live service status, auth mode, and active AI provider priority | [slidepilot-ai.onrender.com/api/health](https://slidepilot-ai.onrender.com/api/health) |
| **Standalone Mobile Remote** | Direct smartphone pairing page served by the Render backend | [slidepilot-ai.onrender.com/remote](https://slidepilot-ai.onrender.com/remote) |

> **Vercel Preview Tip:** If a `*-git-main-*.vercel.app` link prompts external visitors to sign in to Vercel, disable **Vercel Deployment Protection** for preview branches in your Vercel Project Settings or share your primary production `.vercel.app` / custom domain.

---

## At a Glance

| Pillar | What You Get |
|---|---|
| **Dual-Screen Presenting** | Separate **Presenter Console** (`index.html`) and **Projector Display** (`present.html`) with Window Management API support and origin-verified `postMessage` sync |
| **Wireless Phone Remote** | Control slides, laser pointer, pen, highlighter, spotlight, and blank screens from any mobile browser (`remote.html`) over **Local Wi-Fi** or **Internet Mode (HTTPS/WSS)** |
| **Free-First AI Copilot** | Automatic fallback across **Ollama → Gemini → Groq → OpenRouter (`:free` only) → Local BM25 Extractive Fallback**, with SSE streaming and 7 speaker-note styles |
| **Multilingual Voice & NLU** | Shared hybrid NLU pipeline across **English (`en-IN`, `en-US`)**, **Hindi (`hi`)**, **Bengali (`bn`)**, **Hinglish**, and **Bengali-English** |
| **Rehearsal & Analytics** | Practice timer, live `SpeechRecognition` transcript capture, concept coverage checks, and CSV/JSON analytics exports |
| **Zero-Lock-In Privacy** | Local PBKDF2-SHA256 accounts + per-user IndexedDB (`v4`) + JSON backup export/import, with optional Supabase Cloud sync |

---

## System Architecture

```mermaid
flowchart LR
  subgraph Laptop["Laptop Browser"]
    UI["Presenter Console<br/>(index.html)"] <-->|"origin-verified<br/>postMessage"| Proj["Projector Window<br/>(present.html)"]
    UI -->|"Local Mode"| IDB[("IndexedDB v4 +<br/>localStorage")]
  end

  subgraph Cloud["Optional Cloud & Hosting"]
    Vercel["Vercel Static Host<br/>(dist/ + vercel.json rewrites)"]
    Supa[("Supabase Cloud<br/>Auth · Postgres RLS · Storage")]
  end

  subgraph Backend["Node.js Server (server/index.js)"]
    API["HTTP API<br/>/api/ai/* · /api/remote/* · /api/health"]
    WS["RFC 6455 WebSocket Relay<br/>/ws/remote"]
    FB["Fallback /remote UI<br/>(when dist/ absent)"]
  end

  subgraph AI["Free-First AI Chain"]
    O["Ollama (Local)"] --> G["Gemini (Free Tier)"] --> Q["Groq"] --> R["OpenRouter (:free)"] --> L["Local BM25 Fallback"]
  end

  Phone["Smartphone Browser<br/>(/remote)"] <-->|"WSS / WS +<br/>HTTP Fallback"| WS
  UI <-->|"HTTPS / LAN +<br/>WSS / WS"| WS
  UI -->|"SSE / JSON"| API
  API --> AI
  UI <-.->|"Optional Cloud Sync"| Supa
  Vercel -.->|"Serves Frontend"| UI
```

---

## Key Capabilities

### 1. Dual-Window Presenter Console & Projector (`index.html` + `present.html`)
- **Synchronized Dual Windows:** Automatic secondary-monitor placement via the Window Management API with an origin-checked `postMessage` bridge and clean window-close recovery.
- **Private Presenter View:** Current and next slide previews, private speaker notes, slide bookmarks (`B` key & chips), presentation/slide timers, target time warnings, progress bar, and searchable thumbnail overview (`G`).
- **Non-Destructive Slide Tools:** Smooth **Laser Pointer** (`L`), **Digital Pen & Highlighter & Eraser** (`D`), **Spotlight** (`S`), **Zoom & Pan** (`+` / `-` / `0`), and **Black / White / Pause** (`P`) overlays.

### 2. Wireless Smartphone Remote Control (`remote.html`)
- **Zero App Install:** Works in Android Chrome, iPhone Safari, iPadOS, and desktop browsers.
- **Two Connection Modes:**
  - **Local Wi-Fi Mode (Default on localhost):** Instant pairing over your private LAN (`http://<laptop-ip>:5173/remote`)—works 100% offline. Includes adapter IP selection when multiple LAN interfaces exist.
  - **Internet Mode (HTTPS/WSS):** Cross-network remote control via `server/index.js` hosted on Render/Railway/Fly.io, with automatic cold-start wake retries (`◌ Waking Backend…`) and Vercel CDN routing (`/remote?backend=...`).
- **Optimized Real-Time Sync:** Sends slide previews on slide changes and lightweight timer ticks (~150 bytes/sec) in-place without DOM thrashing or WebSocket frame overflows, with automatic HTTP fallback polling (`1.8s`).
- **Secure Multi-Device Pairing:** Cryptographic single-use **6-digit pairing codes** (5-minute TTL), scannable **QR code**, explicit presenter **Approve / Reject** workflow, per-device disconnect, and instant token revocation.

### 3. Free-First AI Copilot & Speaker Notes Generator
- **11 Copilot Actions:** *Ask AI*, *Explain Slide*, *Summarize Slide*, *Explain Diagram* (uses vision only on multimodal models—never hallucinates visual reading on text-only fallbacks), *Generate Key Points*, *Presentation Summary*, *Find Information*, *Simple English*, *Generate Questions*, *Generate Answers*, and *Related Topics*.
- **Context-Aware Retrieval:** Uses lightweight BM25 slide retrieval plus current/surrounding slide context and speaker notes instead of overflowing context windows.
- **Streaming Chat & Notes:** SSE token streaming, copy/regenerate actions, per-deck chat history, model/provider visibility, and 7 speaker-note styles (*short*, *detailed*, *simple*, *technical*, *examples*, *questions*, *transitions*) with TTS read-aloud and `.txt` export.

### 4. Presentation Rehearsal Mode & Analytics
- **Slide-by-Slide Practice:** Live speaking timer, browser `SpeechRecognition` transcription (plus manual editing), extracted concept coverage checks, and missing key-point detection.
- **Honest Offline Metrics:** Tracks genuine slide durations, slides practised, covered vs. missing concepts, voice command success/failure rates, and optional AI coaching—with **CSV** and **JSON** exports.

### 5. Hybrid Multilingual Voice & Text NLU
- Shared hybrid pipeline (`src/services/nlu/nlu-engine.js`) pairing fast local NLU (`src/modules/command-nlp.js`, `src/services/nlu/intent-classifier.js`) with optional AI intent classification (`/api/ai/intent`).
- Supports **English (India)** (`en-IN`), **English (US)** (`en-US`), **Hindi** (`hi`), **Bengali** (`bn`), **Hinglish**, and **Bengali-English**, with conversation memory, reference resolution, spoken TTS confirmations, push-to-talk, and wake-word gating.

### 6. Centralized Preferences & Performance
- **Preferences (`src/services/preferences-service.js`):** Dark/light/system theme, voice language & TTS rate, AI defaults, pointer/spotlight controls, and `.reduced-motion` accessibility with timestamp-guarded Supabase sync.
- **Code-Split Bundles:** Dynamic imports keep `pdfjs-dist`, `@web-ppt/core`, annotation tools, AI Copilot, rehearsal mode, and dashboard views lean.

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 22+** and **npm**
- *(Optional)* **Ollama** installed locally for 100% offline LLM inference

### 1. Clone & Install
```bash
git clone <your-repo-url>
cd SlidePilot_AI-main
npm install
```

### 2. Configure Environment (Optional for Local Mode)
```bash
cp .env.example .env
```
You can leave all API keys and Supabase keys blank in `.env` and still run Presenter View, `.pptx`/`.pdf` rendering, Rehearsal Mode, Local Voice Commands, Analytics, Local Extractive AI fallback, and Local Wi-Fi Smartphone Remote Control.

### 3. Start Full-Stack Development Server
```bash
npm run dev
```
This launches:
- **Node API & WebSocket Server:** `http://0.0.0.0:8787`
- **Vite Frontend Dev Server:** `http://127.0.0.1:5173` (LAN-enabled on `:5173`)

Open **`http://127.0.0.1:5173`** in Chrome or Edge.

### 4. Production Build & Local Preview
```bash
npm run build
npm run preview
```

> For Ollama, Gemini, Groq, OpenRouter, and Supabase setup walkthroughs, see [FREE_SETUP_GUIDE.md](FREE_SETUP_GUIDE.md).

---

## Cloud Deployment (Vercel + Render)

SlidePilot AI splits cleanly into a **static frontend on Vercel** and an **API + WebSocket relay on Render**:

### Part A — Deploy Frontend on Vercel
| Setting | Value |
|---|---|
| **Framework Preset** | `Vite` |
| **Build Command** | `npm run build` |
| **Output Directory** | `dist` |
| **Node.js Version** | `22.x` |
| **Routing** | Handled automatically by [vercel.json](vercel.json) (`/remote` → `/remote.html`, `/present` → `/present.html`) |

**Optional Vercel Environment Variables:**
- `VITE_REMOTE_PUBLIC_URL` — Your Render backend URL (e.g., `https://slidepilot-ai.onrender.com`)
- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` — Enable Supabase Cloud Mode
- `VITE_SUPABASE_STORAGE_BUCKET` — Defaults to `presentations`

### Part B — Deploy Backend Relay on Render
1. Push your latest repository changes to GitHub.
2. In **Render Dashboard**, click **New + → Web Service** and connect your GitHub repository.
3. Configure the service:
   | Setting | Value |
   |---|---|
   | **Runtime** | `Node` |
   | **Build Command** | `npm install --include=dev && npm run build` |
   | **Start Command** | `npm start` |
   | **Instance Type** | `Free` |
4. Add **Environment Variables** on Render:
   | Key | Value | Purpose |
   |---|---|---|
   | `NODE_ENV` | `production` | Production runtime |
   | `REQUIRE_API_AUTH` | `false` | Allows Vercel Local Mode & localhost Internet Mode remote pairing |
   | `REMOTE_LAN_ENABLED` | `true` | Enables remote endpoints |
   | `AI_PROVIDER` | `gemini` *(or `groq` / `openrouter`)* | Primary cloud AI provider |
   | `AI_PROVIDER_PRIORITY` | `gemini,groq,openrouter` | Fallback chain |
   | `GEMINI_API_KEY` / `GEMINI_MODEL` | *(your key)* / `gemini-2.5-flash` | Free-tier Gemini API |
   | `SUPABASE_URL` & `SUPABASE_ANON_KEY` | *(optional)* | Verifies Cloud Mode JWTs on `/api/ai/*` |
5. After deploy, verify:
   - `https://<your-service>.onrender.com/` → **Backend Online** page (`200 OK`)
   - `https://<your-service>.onrender.com/api/health` → `{ "ok": true, ... }`
   - `https://<your-service>.onrender.com/remote` → Smartphone Remote UI

> Render's `PORT` environment variable is automatically respected by [server/config.js](server/config.js).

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
- Database schema, triggers, Storage bucket, and RLS policies live in [server/schema/supabase-schema.sql](server/schema/supabase-schema.sql).

---

## Free-First AI Provider Pipeline

All AI requests route through `server/index.js` so provider API keys never ship in frontend bundles:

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
- **No silent paid-model fallback:** `OpenRouterProvider` validates model IDs and rejects non-`:free` models automatically.

---

## Smartphone Remote Control

1. Start a presentation (`Present ▶`) and click **📱 Connect Smartphone** in the Presenter Console.
2. Choose your connection mode:
   - **Local Wi-Fi Mode:** Ensure your laptop and phone share the same **private Wi-Fi** (not Guest/AP-isolated Wi-Fi). Scan the QR code (or open `http://<laptop-ip>:5173/remote`).
   - **Internet Mode (HTTPS):** Works across different networks (e.g., laptop on Wi-Fi + phone on cellular data, or when presenting from **Vercel**). Enter your Render `https://...` backend URL and scan the generated QR code.
3. Enter the **6-digit single-use pairing code** on your phone and click **Approve** in the laptop modal.
4. Control slides, swipe to navigate, read private speaker notes, and use the live **Laser / Pen / Highlighter / Eraser / Black & White Screen / Pause** controls in real time.

Full details and firewall tips: [REMOTE_CONTROL_GUIDE.md](REMOTE_CONTROL_GUIDE.md).

---

## Project Layout

```text
├── index.html                              # Main dashboard & Presenter Console entry
├── present.html                            # Dual-window Projector display entry
├── remote.html                             # Responsive Smartphone Remote Controller entry
├── slidepilotai-logo.svg                   # Application logo & favicon
├── vercel.json                             # Vercel clean-URL rewrites (/remote, /present)
├── vite.config.js                          # Multi-entry Vite config, /api & /ws proxies, preview rewrites
├── playwright.config.mjs                   # Playwright desktop & mobile E2E config
├── scripts/dev.mjs                         # Launches Node API/WS server + Vite dev server concurrently
├── server/
│   ├── index.js                            # Native node:http API server, root status, & /remote hosting
│   ├── config.js                           # Env loader (PORT/API_PORT), LAN flags, rate limits, security
│   ├── remote-fallback-html.js             # Self-contained /remote UI fallback when dist/ is absent
│   ├── ws/remote-ws.js                     # Pure-Node RFC 6455 WebSocket relay (/ws/remote)
│   ├── middleware/
│   │   ├── auth.js                         # Supabase Bearer JWT verification & loopback boundary check
│   │   ├── rate-limit.js                   # Sliding-window HTTP 429 rate limiter
│   │   └── validation.js                   # CORS (HTTP/HTTPS + LAN/Vercel), JSON limits & sanitization
│   ├── providers/                          # Ollama, Gemini, Groq, OpenRouter (:free), fallback registry
│   ├── prompts/                            # Copilot, speaker notes, rehearsal feedback prompt builders
│   ├── services/remote-session-service.js  # Single-use pairing, multi-device auth, delta state sync
│   ├── schema/supabase-schema.sql          # Postgres tables, triggers, Storage & RLS policies
│   └── utils/network.js                    # LAN IPv4 discovery & origin allowlist helpers
├── src/
│   ├── main.js                             # App controller, router, presenter & remote orchestration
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

- **Server-Side JWT Verification:** Protected `/api/ai/*` routes validate `Authorization: Bearer <token>` via Supabase `auth.getUser(token)` and reject unauthenticated non-loopback requests (`401 AUTH_REQUIRED`). Setting `REQUIRE_API_AUTH=true` enforces JWT verification across `/api/remote/sessions` and `/api/remote/network` as well.
- **No Frontend Secrets:** `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, and Supabase service-role keys never ship in `VITE_*` variables or client bundles.
- **Remote Pairing Security:** Cryptographic `randomInt` 6-digit codes (single-use, 5-minute TTL), failed-pair rate limiting (`429`), explicit presenter approval, 256-bit `hostToken`/`remoteToken` separation sent in WebSocket `AUTH` frames (never URLs), strict command allowlists, and `[0, 1]` coordinate bounds.
- Full security architecture: [SECURITY.md](SECURITY.md).

---

## Environment Configuration

Copy [.env.example](.env.example) to `.env`:

| Variable | Default | Description |
|---|---|---|
| `PORT` / `API_PORT` | `8787` | API & WebSocket port (`PORT` takes precedence on Render/cloud hosts) |
| `API_HOST` | `0.0.0.0` | Bind address (`127.0.0.1` when `REMOTE_LAN_ENABLED=false`) |
| `VITE_PORT` | `5173` | Vite dev server port |
| `REMOTE_LAN_ENABLED` | `true` | Enables local Wi-Fi smartphone remote binding & LAN origin allowlisting |
| `VITE_REMOTE_PUBLIC_URL` / `REMOTE_PUBLIC_URL` | *(empty)* | HTTPS backend origin for Internet Mode (e.g., `https://slidepilot-ai.onrender.com`) |
| `ALLOWED_ORIGINS` | `localhost` + `127.0.0.1` | Comma-separated extra allowed origins (`*.vercel.app` & same-host HTTPS allowed automatically) |
| `REQUIRE_API_AUTH` | `false` | Set `true` to require verified Supabase JWTs on all protected endpoints including localhost |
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
| `npm start` | Starts the production Node API & WebSocket server (`node server/index.js`) |
| `npm run server` | Alias to start only the Node API & WebSocket server |
| `npm run dev:vite` | Starts Vite strictly bound to `127.0.0.1` |
| `npm run build` | Builds optimized multi-entry production assets into `dist/` |
| `npm run preview` | Previews `dist/` build with `/api`, `/ws`, and `/remote` support |
| `npm test` | Runs all Node unit & integration tests (`tests/unit/*.test.mjs`, `tests/integration/*.test.mjs`) |
| `npm run test:unit` | Runs unit tests only |
| `npm run test:integration` | Runs backend API, JWT security, WebSocket remote, and `postMessage` bridge tests |
| `npm run test:e2e:local` | Runs Playwright E2E for Local Mode & Smartphone Remote (`app.spec.mjs`, `remote.spec.mjs`) |
| `npm run test:e2e:cloud` | Runs live Supabase Auth E2E (`supabase-live.spec.mjs`; skips cleanly if `E2E_*` vars are unset) |
| `npm run test:e2e` | Runs the complete Playwright E2E suite |

See [TESTING.md](TESTING.md) for configuring live Supabase E2E test credentials.

---

## Troubleshooting

- **Internet Mode shows `◌ Waking Backend…` or takes ~30s on first connect:** Free Render web services sleep after 15 minutes of inactivity. Wait for the automatic wake retry to complete, or visit `https://<your-render-url>/api/health` once before presenting.
- **Internet Mode shows `● Backend Offline` on Vercel:** Verify your Render service is live at `/api/health`, check that `REQUIRE_API_AUTH` is `false` on Render if using Local Mode, and confirm the **Online Backend URL** in the Connect Smartphone dialog matches your `https://...onrender.com` URL.
- **Smartphone cannot connect in Local Wi-Fi Mode:** Ensure both devices are on the **same private Wi-Fi** (not cellular data or Guest/Campus AP-isolated Wi-Fi), allow Node.js on Private networks in Windows Defender Firewall for ports `5173` and `8787`, and switch the **Network adapter IP** dropdown in the modal if your laptop has virtual/VPN adapters.
- **AI Copilot uses local extractive fallback:** When running static-only on Vercel without a backend URL, or when no keys are configured locally, SlidePilot uses the offline BM25 extractive fallback. Enable **Ollama** (`OLLAMA_ENABLED=true`) or add a Gemini/Groq/OpenRouter key in `.env` / Render Environment Variables.
- **Voice commands / microphone not working:** `SpeechRecognition` works best in Chrome/Edge over `https://` (like Vercel) or `localhost` with microphone permission enabled; text command input and manual rehearsal transcript editing work everywhere.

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
