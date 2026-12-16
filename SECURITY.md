# SlidePilot AI v3.0 — Security Architecture

## 1. Authentication & Trust Boundaries
- **Local Mode (Offline):** Uses browser PBKDF2 (120,000 SHA-256 iterations + random 16-byte salt) per user in `localStorage`, with IndexedDB records isolated by `ownerId`. No default or guest account exists.
- **Cloud Mode (Supabase):** Uses Supabase Auth (`signUp`, `signInWithPassword`, `signInWithOAuth`) and PostgreSQL Row Level Security (RLS) across all tables (`profiles`, `presentations`, `speaker_notes`, `ai_chats`, `analytics_sessions`, `rehearsal_sessions`) and private `presentations` Storage bucket policies.
- **Server-Side JWT Verification (`server/middleware/auth.js`):**
  - Protected routes (`/api/ai/chat`, `/api/ai/speaker-notes`, `/api/ai/intent`, `/api/ai/analytics-report`, `/api/ai/rehearsal-feedback`, `/api/remote/sessions`) validate `Authorization: Bearer <token>` via Supabase `auth.getUser(token)` whenever Supabase is configured or `REQUIRE_API_AUTH=true`.
  - User IDs are derived strictly from the verified token — client-supplied user IDs are never trusted.
  - Missing, malformed, invalid, or expired tokens return HTTP `401` (`MISSING_TOKEN`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `UNAUTHORIZED`).
  - When running purely locally without Supabase credentials, protected API endpoints only accept local loopback (`127.0.0.1` / `::1`) connections; non-loopback requests are rejected with `401`.

## 2. Rate Limiting, CORS & Input Validation
- **Rate Limiting (`server/middleware/rate-limit.js`):** Configurable sliding-window limits return HTTP `429` with `Retry-After` on AI routes (`RATE_LIMIT_AI_MAX`, default 40/min), remote session creation (`RATE_LIMIT_REMOTE_CREATE_MAX`, default 12/min), and remote pairing (`RATE_LIMIT_REMOTE_PAIR_MAX`, default 15/min).
- **CORS (`server/middleware/validation.js`):** Checks `Origin` against `ALLOWED_ORIGINS` (defaulting to Vite dev/preview localhost origins) and rejects disallowed origins with HTTP `403` (`CORS_FORBIDDEN`).
- **Payload & Content Validation:** Enforces `Content-Type: application/json` (`415`), per-route byte size limits (`413`), structured parameter validation (`400`), provider allowlisting, free-only OpenRouter model enforcement (`isFreeOpenRouterModel`), and secret-redacting error sanitization (`sanitizeErrorMessage`).

## 3. Remote Session & Projector Security
- **Mobile Remote:** Uses 6-digit pairing codes + separate 256-bit `hostToken` and `remoteToken` Bearer credentials, 4-hour TTL expiration, host ownership binding (`hostUserId`), and strict command allowlisting + coordinate bounds validation (`[0, 1]`).
- **Projector `postMessage` Bridge:** Enforces `window.location.origin` checks in both `presentation-manager.js` and `present-main.js`.
- **Key Hygiene:** `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, and Supabase service-role keys are never included in `VITE_*` variables or frontend code.
