# SlidePilot AI v3.0 — Free & Open-Source Setup Guide

SlidePilot AI v3.0 is built to develop, test, and operate **without paid subscriptions or commercial libraries**.

---

## 1. Run 100% Locally (Zero Cloud Credentials)

1. Install Node.js 22+ and dependencies:
   ```bash
   npm install
   cp .env.example .env
   ```
2. Leave all cloud keys blank in `.env`.
3. Start the Vite frontend + Node.js API server:
   ```bash
   npm run dev
   ```
4. Open `http://127.0.0.1:5173`, create a local account (stored with PBKDF2 in your browser), upload `.pptx` or `.pdf` files to IndexedDB, and use Presenter View, Rehearsal Mode, Voice Control, and Local Extractive AI fallback offline.

---

## 2. Configure Ollama (100% Free Local AI)

1. Install Ollama from `https://ollama.com`.
2. Pull an open-source model:
   ```bash
   ollama pull llama3.2
   ```
3. In `.env`:
   ```env
   AI_PROVIDER=ollama
   OLLAMA_ENABLED=true
   OLLAMA_BASE_URL=http://127.0.0.1:11434
   OLLAMA_MODEL=llama3.2
   ```
4. Restart `npm run dev`. All prompts stay on your machine with zero API cost.

---

## 3. Configure Optional Free-Tier Cloud AI Providers

SlidePilot AI uses the free fallback chain **`ollama -> gemini -> groq -> openrouter -> local extractive fallback`**.

### Google Gemini (Free Tier via Google AI Studio)
- Create a free API key in Google AI Studio.
- Set `GEMINI_API_KEY=...` and `GEMINI_MODEL=gemini-2.5-flash` in `.env`.
- Note: Free-tier rate/daily quotas apply per Google AI Studio terms.

### Groq (Free Developer Tier)
- Create a free Groq developer key.
- Set `GROQ_API_KEY=...` and `GROQ_MODEL=llama-3.3-70b-versatile`.
- Rate limits (`429`) trigger automatic fallback to the next configured free provider.

### OpenRouter (Strictly `:free` Models Only)
- Create a free OpenRouter key.
- Set `OPENROUTER_API_KEY=...` and `OPENROUTER_MODEL=openrouter/free` (or a model ending in `:free`).
- `OpenRouterProvider` explicitly rejects non-`:free` model names and defaults back to `openrouter/free` so paid models are never selected automatically.

---

## 4. Configure Optional Supabase Free Tier (Cloud Mode)

1. Create a free Supabase project.
2. Open the Supabase SQL Editor and run `server/schema/supabase-schema.sql`.
3. Copy your project URL and **publishable/anon key** (never the `service_role` key!) into `.env`:
   ```env
   VITE_SUPABASE_URL=https://<your-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-publishable-or-anon-key>
   VITE_SUPABASE_STORAGE_BUCKET=presentations
   ```
4. In SlidePilot **Settings → Storage, Account & Backup**, switch between **Local Mode** and **Cloud Mode** at any time without deleting local files.

---

## 5. Production Build & Free Hosting

```bash
npm run build
npm run preview
```

- Static frontend assets build into `dist/` (`index.html`, `present.html`, `remote.html`).
- You can host `dist/` + the lightweight Node API server (`node server/index.js`) locally or on free-tier Node/static hosting (e.g., Vercel / Render / Fly / self-hosted) with environment variables configured on the host.
