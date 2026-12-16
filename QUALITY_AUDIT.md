# SlidePilot AI v3.0 — Quality & Readiness Audit

## Architecture & Feature Verification
- **Free & Open-Source Stack:** Built on Vite, Vanilla ES Modules, Node.js built-in `node:http` / `node:crypto`, pure-Node RFC 6455 WebSocket relay (`/ws/remote`), `@web-ppt/core`, `pdfjs-dist`, `lucide`, `qrcode`, and optional free-tier `@supabase/supabase-js` / `@google/genai` / Ollama / Groq / OpenRouter (`:free` models only).
- **Local-First Operation:** Works 100% offline in Local Mode (IndexedDB v4 + PBKDF2 local accounts + local extractive AI fallback + local Rehearsal Mode) and on trusted private Wi-Fi LANs (`REMOTE_LAN_ENABLED=true`) with zero cloud credentials required.
- **Security Posture:**
  - Protected backend endpoints (`/api/ai/*`, `/api/remote/network`, `/api/remote/sessions`) verify any supplied Supabase Bearer JWT server-side via `auth.getUser(token)`, reject all non-loopback unauthenticated requests (`401 AUTH_REQUIRED`), reject missing tokens strictly whenever `REQUIRE_API_AUTH=true`, and allow unauthenticated Local Mode access only from loopback (`127.0.0.1` / `::1`) when `REQUIRE_API_AUTH` is not enabled.
  - Rate limiting (`429`), CORS allowlist (`403`, dynamically scoped to configured origins and active local LAN interface IPs), Content-Type validation (`415`), payload size limits (`413`), and secret-redacting error sanitization are active across `/api/*`.
  - Mobile remote pairing uses `crypto.randomInt` single-use 6-digit codes with a 5-minute TTL, presenter approval/rejection, separate host/remote 256-bit Bearer tokens sent via `/ws/remote` `AUTH` payload (never in URLs), 4-hour session TTL, command deduplication, multi-device revocation, and allowlisted/bounded commands.
- **Performance & Bundle Splitting:** Dynamic imports isolate `pdfjs-dist` (`444.23 kB`), `pdf.worker.min` (`1,271.91 kB` worker), `@web-ppt/core` (`381.08 kB`), `annotations` (`2.09 kB`), `presenter-console` (`20.96 kB`), `remote-connect-modal` (`33.42 kB`), `remote` (`18.21 kB`), and dashboard route views, eliminating Vite >500 kB chunk warnings.

## Known Boundaries & Honest Disclosures
- **PDF.js Worker Asset:** `pdfjs-dist` still ships its standard `pdf.worker.min` (`1,271.91 kB`) asset, which is now loaded asynchronously by the browser worker only when opening a `.pdf` file.
- **Multimodal Diagram Analysis:** Visual slide snapshots are sent only to vision-capable providers (e.g., Gemini); text-only providers and Local Extractive Fallback explicitly state when only extracted text was analyzed.
- **Rehearsal Mode Metrics:** Rehearsal Mode tracks real speaking durations and keyword concept coverage against slide text/notes; it never claims to measure pronunciation, vocal confidence, or emotions.
- **Cloud E2E Verification:** `tests/e2e/supabase-live.spec.mjs` requires dedicated `E2E_*` test credentials and is explicitly skipped when those variables are absent.
