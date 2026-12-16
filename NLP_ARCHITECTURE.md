# SlidePilot AI v3.0 — Natural Language Understanding (NLU) Architecture

SlidePilot AI v3.0 replaces brittle regex-only matching with a modular **hybrid Natural Language Understanding (NLU) pipeline** shared across both **voice input** (`SpeechRecognition`) and **conversational text input** (Copilot Chat & Voice Command Console).

---

## 1. End-to-End Pipeline

Every user utterance passes through the same pipeline orchestrated by `src/services/nlu/nlu-engine.js`:

```text
USER INPUT (Voice or Text)
   │
   ▼
INPUT NORMALIZATION (src/services/nlu/language-detector.js)
   │  Unicode NFKC, localized numerals (०-९ / ০-৯ → 0-9),
   │  self-correction clause extraction ("wait no, slide 6"),
   │  common ASR typo fixes, negation detection
   ▼
LANGUAGE DETECTION (src/services/nlu/language-detector.js)
   │  English (en-IN / en-US), Hindi (hi), Bengali (bn),
   │  Hinglish (hi-en), Bengali-English (bn-en)
   ▼
CONVERSATION CONTEXT (src/services/nlu/conversation-manager.js)
   │  Active slide, previous slide/topic, recent turns,
   │  pending clarification or confirmation state
   ▼
INTENT CLASSIFICATION & ENTITY EXTRACTION (src/services/nlu/intent-classifier.js)
   │  Local semantic classifier + multi-step clause splitter
   │  + optional AI NLU escalation (/api/ai/intent) when uncertain
   ▼
CONTEXT RESOLUTION
   │  Resolves "it", "this", "more simply", "two examples", "compare with previous"
   ▼
CONFIDENCE EVALUATION & ACTION PLANNING (src/services/nlu/action-planner.js)
   │  High (>=0.75) → Validate & execute
   │  Medium (0.48–0.74) → Ask clarification question
   │  Low (<0.48) → Conversational reply / clarify (no blind execution)
   ▼
VALIDATION & EXECUTION
   │  Slide bounds check, live-projector checks, conflict removal,
   │  destructive action confirmation ("End presentation")
   ▼
NATURAL RESPONSE GENERATION & CONVERSATION MEMORY UPDATE
```

---

## 2. Intent Categories (`src/services/nlu/intent-classifier.js`)

| Category | Supported Intents |
|---|---|
| **`PRESENTATION_NAVIGATION`** | `NEXT_SLIDE`, `PREVIOUS_SLIDE`, `NAV_OFFSET`, `FIRST_SLIDE`, `LAST_SLIDE`, `GO_TO_SLIDE`, `FIND_SLIDE`, `HISTORY_BACK`, `ZOOM_IN`, `ZOOM_OUT`, `ZOOM_RESET`, `PAN_VIEW`, `FOCUS_IMAGE` |
| **`PRESENTATION_CONTROL`** | `START_PRESENTATION`, `PAUSE_PRESENTATION`, `RESUME_PRESENTATION`, `END_PRESENTATION`, `BLACK_SCREEN`, `WHITE_SCREEN`, `NORMAL_SCREEN`, `TOGGLE_LASER`, `TOGGLE_PEN`, `TOGGLE_SPOTLIGHT`, `CLEAR_ANNOTATIONS`, `REPEAT_LAST` |
| **`PRESENTATION_INFORMATION`** | `EXPLAIN_CURRENT_SLIDE`, `SUMMARIZE_CURRENT_SLIDE`, `EXPLAIN_DIAGRAM`, `EXPLAIN_CHART`, `EXPLAIN_TOPIC`, `SUMMARIZE_PRESENTATION`, `FIND_INFORMATION`, `COMPARE_TOPICS` |
| **`PRESENTER_ASSISTANCE`** | `GENERATE_SPEAKER_NOTES`, `SUGGEST_EXAMPLES`, `SIMPLIFY_EXPLANATION`, `GENERATE_QUESTIONS`, `IDENTIFY_KEY_POINTS` |
| **`CONVERSATION`** | `GREETING`, `THANKS`, `GOODBYE`, `FOLLOW_UP_QUESTION`, `CLARIFICATION`, `GENERAL_QUESTION`, `NEGATED_COMMAND`, `CONFIRMATION_YES`, `CONFIRMATION_NO` |
| **`MULTI_STEP_ACTION`** | Compound action plans such as `"Go to slide 5 and explain it"` or `"Go back and explain the diagram"` |

---

## 3. Multilingual Support

- **English (India)** (`en-IN`) & **English (US)** (`en-US`)
- **Hindi** (`hi`, Devanagari script + localized numerals `०-९` & spoken words `एक`–`दस`)
- **Bengali** (`bn`, Bengali script + localized numerals `০-৯` & spoken words `এক`–`দশ`, excluding shared Indic `।` danda from Devanagari false positives)
- **Hinglish & Bengali-English Mixed** (`hinglish`, `bn-en`): Preserves technical English terminology cleanly (`topic`, `diagram`, `speaker notes`, `API`, `machine learning`) and forwards `responseLanguage` to `/api/ai/chat` so LLM responses match the presenter's language naturally.

---

## 4. Free & Local-First AI Fallback

1. **Deterministic & Semantic Local NLU:** Executes all navigation, presentation controls, multi-step plans, negations, clarifications, and context resolutions offline (`~0.6 ms` average) with zero network latency or paid API calls.
2. **Optional Local LLM (Ollama) / Free Cloud Tiers (Gemini, Groq, OpenRouter `:free`):** Only invoked for generative explanations, Q&A, speaker notes, or uncertain semantic intents (`/api/ai/intent`).
3. **Offline Extractive Fallback:** When no live LLM is configured or reachable, SlidePilot falls back to local BM25 slide retrieval (`src/modules/local-ai-fallback.js`) without ever claiming visual diagram inspection or fabricated facts.
