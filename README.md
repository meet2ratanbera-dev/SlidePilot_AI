# SlidePilot AI — AI-Powered Presentation Assistant

SlidePilot AI combines **Microsoft PowerPoint Presenter View**, a **Gemini AI Presentation Copilot**, **multilingual voice control**, **real-time annotation & laser tools**, **session analytics**, and a **paired mobile remote controller** powered by a mandatory **Supabase** backend.

## Features

- **Smart Presenter View & Projector Mode:** Dual-window presentation (`index.html` + `present.html`) with automatic secondary display detection, current & next slide previews, live presentation & slide timers, target time alerts, and a searchable slide overview thumbnail grid.
- **Presentation Tools:** Synchronized **Laser Pointer** (with size options), **Digital Pen** (freehand, arrow, circle, underline, eraser, undo/clear), and **Spotlight Mode** (adjustable radius) rendered non-destructively in overlays.
- **AI Presentation Copilot (Backend-Secured):** Powered by `@google/genai` (`gemini-4-hydrogen`) behind a Node.js API server (`/api/ai/*`) with modular provider adapters (`gemini`, `groq`, `openrouter`), streaming SSE chat, BM25-style slide chunk retrieval, multimodal diagram explanation, and AI speaker notes generation.
- **Advanced Voice Control:** Fast local regex NLP (`src/modules/command-nlp.js`) + AI intent fallback, multilingual support (`en-IN`, `en-US`, `hi-IN`, `bn-IN`), `SpeechSynthesis` spoken confirmations, command history, and a modular wake-word architecture (`Hey SlidePilot`).
- **UUID File Management & Analytics:** Supabase PostgreSQL + Storage with strict Row Level Security (RLS), rename, delete, duplicate, favourite, categories, search/sort/filter, real session duration/voice analytics, SVG charts, and completion reports.
- **Mandatory Supabase Auth & Backend + Mobile Remote:** Authentication (Email/Password & Google OAuth), presentations, speaker notes, AI chat history, and analytics sessions are stored in Supabase (see `server/schema/supabase-schema.sql`). Includes a session-authenticated mobile remote controller at `/remote.html`.

## Setup & Running

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables & Supabase schema:**
   Copy `.env.example` to `.env` and add your `GEMINI_API_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`:
   ```bash
   cp .env.example .env
   ```
   Apply `server/schema/supabase-schema.sql` to your Supabase project before signing in.
   *(Never expose secret keys in frontend JavaScript; `GEMINI_API_KEY` is read strictly by `server/index.js`.)*

3. **Run in development (starts API server + Vite):**
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:5173`.

4. **Production build & tests:**
   ```bash
   npm run build
   npm test
   ```
