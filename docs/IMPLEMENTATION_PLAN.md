# SlidePilot_AI — Architectural Analysis & Upgrade Implementation Plan

## 1. Existing Architecture Assessment

- **Runtime & Build:** Client-only Vite (`^8.3.8`) web application with two HTML entry points (`index.html` for the welcome/dashboard/presenter console, `present.html` for the popup projector display). `package.json` currently lacks `"type": "module"`, production `"build"` / `"preview"` scripts, a `vite.config.js` multi-page configuration, and any test scripts.
- **Core Dependencies:**
  - `@web-ppt/core` (`^0.8.0`): Client-side `.pptx` parsing (`parse`), SVG slide rendering (`renderSlideToSvg`), and text extraction (`slideText`).
  - `pdfjs-dist` (`^6.5.438`): Client-side `.pdf` rendering onto `<canvas>` using `pdf.worker.min.mjs`.
- **State, Storage & Auth:**
  - `IndexedDB` (`slidepilot-presentations`, v1) stores file `Blob`s in an `files` object store keyed by `name` (filename).
  - `localStorage` stores theme (`slidepilot-theme`), recent metadata up to 6 items (`slidepilot-recent`), and a single local PBKDF2-hashed account (`slidepilot-local-account`).
  - Google Sign-In is currently a non-functional stub message.
- **Presentation & Voice Flow:**
  - Dual-window architecture via `window.open('present.html')`, multi-display placement via `window.getScreenDetails()`, and `window.postMessage` synchronization.
  - Web Speech API (`SpeechRecognition`) hardcoded to `en-IN` feeds `interpretPresentationCommand()` in `command-nlp.js` with `110ms` interim fast-command execution and exponential backoff reconnection.

---

## 2. Problems Identified

1. **Monolithic Frontend Code:** `app.js` (521 lines) mixes authentication, IndexedDB storage, UI routing, help filtering, voice recognition, and projector orchestration. `styles.css` + `dashboard-overrides.css` overlap with conflicting selectors and hardcoded profile defaults (`"Amrita Das"`).
2. **Unsafe IndexedDB Keying:** Using `name` as the `keyPath` causes silent overwrites when two presentations share a filename. No rename, delete, duplicate, favourite, category, sort, or type-filter capabilities exist.
3. **Missing Multi-Page Vite Build Config:** `vite build` without `rollupOptions.input` omits `present.html`, breaking production projector mode.
4. **Dual-Window Lifecycle & Rendering Gaps:**
   - Closing `present.html` manually does not notify `app.js` to exit presenting mode.
   - `postMessage` handlers accept `'*'` without origin checks.
   - `present.js` calls `renderCurrentSlide()` without `await` in `showPowerPoint` and PDF `focusImage()`; `focusImage()` fails on `foreignObject img` or null `presentation`.
   - No slide previews, thumbnails, timers, laser pointer, digital pen annotations, or spotlight mode.
5. **Voice Control Limitations:** Hardcoded `en-IN`, no spoken feedback (`SpeechSynthesis`), `enableVoice()` accidentally toggles voice off if called while active, numeric word parsing stops at 29, no multi-slide step back, no AI intent fallback, and ASCII-only interim regex strips non-Latin scripts (Hindi/Bengali).
6. **Zero AI & Analytics Capabilities:** No backend proxy for secure Gemini API usage, no presentation text/chunk indexing, no AI chat/copilot or speaker note generation, and no real session analytics.
7. **Unused Assets & Dead Views:** `slidepilotai-logo.svg` is unused; `#nlpPage` exists in `index.html` with no navigation item.

---

## 3. Proposed Changes

### Milestone 1 — Foundation, Design System & File Management
- Add `vite.config.js` (multi-page inputs + `/api` proxy), `package.json` scripts (`dev`, `server`, `build`, `preview`, `test`), and `.env.example`.
- Modularize codebase into `src/` (`components/`, `modules/`, `services/`, `utils/`, `styles/`), keeping `command-nlp.js` as a backward-compatible re-export.
- Implement a cohesive dark-navy SaaS design system (`tokens.css` + modular stylesheets) inspired by Linear/Raycast with Inter + Manrope typography, glassmorphic surfaces, light/dark themes, loading skeletons, animated modals, and responsive layouts.
- Redesign Dashboard & Sidebar with all 8 sections: Dashboard, My Presentations, Recent Files, AI Assistant, Presentation Analytics, Voice Commands, Settings, Help Center.
- Upgrade IndexedDB to v2 (`database-service.js`) with **UUID primary keys** (`id`, `name`, `originalName`, `fileType`, `fileSize`, `uploadedAt`, `lastOpened`, `isFavourite`, `category`, `blob`), migrating existing v1 records automatically without data loss. Add full file management (rename, delete, duplicate, favourite, search, sort, filter, categories, confirmation modals).
- Fix projector lifecycle sync (`SLIDEPILOT_CLOSED`), origin verification, and `present.js` rendering/focus bugs.

### Milestone 2 — Smart Presenter Console & Advanced Presentation Controls
- Upgrade Presenter Console with live **Current Slide Preview**, **Next Slide Preview**, editable/savable **Speaker Notes**, **Presentation Timer & Current Slide Timer** (pause/resume, optional target time, warning alert), and **Slide Overview** thumbnail grid with search.
- Implement synchronized **Laser Pointer** (normalized coordinates, pointer size options, rendered as overlay on projector).
- Implement **Digital Pen Annotations** (freehand, arrow, circle, underline, eraser, undo, clear all) rendered in a non-destructive SVG/Canvas overlay synchronized to the projector.
- Implement **Spotlight Mode** (selectable/movable spotlight region dimming surrounding slide content, adjustable radius).
- Expand **Keyboard Shortcuts** (navigation, zoom, laser, spotlight, annotation, fullscreen) and document them interactively in the Help Center.

### Milestone 3 — Secure AI Presentation Copilot
- Build a lightweight Node.js API server (`server/index.js`) using the official `@google/genai` SDK (`gemini-4-hydrogen` default) behind `/api/ai/*` endpoints so `GEMINI_API_KEY` never leaves the server.
- Design a modular provider registry (`gemini-provider.js`, plus extensible `groq-provider.js` and `openrouter-provider.js` adapters).
- Implement client-side presentation content extraction (`presentation-service.js`) for both `.pptx` and `.pdf` (per-slide title, text, speaker notes, image/diagram metadata) plus chunking & TF-IDF/BM25-style semantic retrieval so large decks don't overload prompts.
- Implement all 10 AI Copilot features in a streaming chat UI (`ai-chat.js`): Ask AI, Explain Current Slide, Summarize Slide, Key Points, Explain Diagram (including multimodal slide snapshot when supported), Presentation Summary, Find Information, Suggest Explanation, Related Topics, Audience Question Generation. Clearly separate presentation-derived facts from general knowledge.
- Add AI Speaker Notes generation, editing, saving, regeneration, and read-aloud in the Presenter Console.

### Milestone 4 — Advanced Voice Intelligence
- Keep and enhance regex `command-nlp.js` (numbers 1–99+, multi-slide steps like `"move back two slides"`, AI commands, pause/resume/start/end, zoom/focus/pan).
- Add AI intent recognition fallback (`/api/ai/intent`) for complex natural-language voice commands.
- Add multilingual recognition selector (`en-IN`, `en-US`, `hi-IN`, `bn-IN`), `SpeechSynthesis` spoken confirmation toggle, listening animation, duplicate suppression, and command execution history.
- Design and document an explicit, honest Wake-Word ("Hey SlidePilot") architecture (optional Web Audio / AudioWorklet energy+keyword gate or Picovoice/Porcupine adapter hook when configured, with clear fallback to manual push/toggle listening—never pretending `SpeechRecognition` provides reliable always-on wake-word detection).

### Milestone 5 — Analytics, Cloud Architecture & Mobile Remote Prototype
- Implement `analytics.js` tracking only real recorded events in IndexedDB (`sessions`, `slideVisits`, `voiceCommands`), rendering pure-SVG charts (`analytics-charts.js`) and real **Presentation Completion Reports** with optional AI recommendations when Gemini is configured.
- Implement dual-mode storage/auth architecture (`Local Mode` default + optional `Cloud Mode` via Supabase Auth, Google OAuth, PostgreSQL RLS schema in `server/schema/supabase-schema.sql`, and Supabase Storage sync). Never requires Supabase credentials to run locally.
- Implement a secure session-based **Mobile Remote Controller** prototype (`remote.html` + `server/services/remote-session-service.js`) using short-lived pairing codes + Bearer session tokens and Server-Sent Events (SSE) relay for next/previous, slide jump, timer view, pause/resume, and laser pointer sync.

---

## 4. Files to Modify & Create

### Modified Existing Files
- `package.json`, `index.html`, `present.html`, `command-nlp.js` (re-export shim)

### New Files
- Config & Env: `.env.example`, `vite.config.js`, `scripts/dev.mjs`
- Backend: `server/index.js`, `server/config.js`, `server/providers/*.js`, `server/services/*.js`, `server/schema/supabase-schema.sql`
- Frontend Entrypoints: `remote.html`, `src/main.js`, `src/present-main.js`, `src/remote-main.js`
- Modules, Services, Components, Utils & Styles under `src/` (modularized as outlined above)
- Tests under `tests/unit/`, `tests/integration/`, `tests/e2e/`

---

## 5. Dependencies & Potential Breaking Changes

- **Dependencies to Add:**
  - `@google/genai` (backend Gemini SDK)
  - `@supabase/supabase-js` (optional cloud mode client; gracefully unused when unconfigured)
- **Potential Breaking Changes & Mitigations:**
  - *IndexedDB schema v1 → v2 (`keyPath: 'name'` → `keyPath: 'id'`):* Mitigated with an atomic `onupgradeneeded` migration that assigns deterministic/new UUIDs to existing `files` records and preserves all blobs and `localStorage` recent entries.
  - *Vite Multi-Page Build:* Updating `index.html` and `present.html` module entrypoints and defining `vite.config.js` ensures both dev and `vite build` output work identically.
  - *API Server Requirement for AI/Remote:* Plain `vite` static hosting cannot protect `GEMINI_API_KEY`; `npm run dev` will launch both the Node API server and Vite with `/api` proxy. When API key is missing, the app remains 100% functional locally and clearly indicates AI configuration status.
