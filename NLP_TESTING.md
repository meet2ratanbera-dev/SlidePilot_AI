# SlidePilot AI v3.0 — NLU Evaluation & Testing Report

## 1. Benchmark Dataset & Scope

- **Dataset file:** `tests/fixtures/nlu-dataset.mjs` (**119** annotated natural-language utterances)
- **Test suite:** `tests/unit/nlu-engine.test.mjs`, `tests/unit/command-nlp.test.mjs`, and E2E tests in `tests/e2e/app.spec.mjs`

Categories covered:
- **English & Indian English paraphrases** (navigation, zoom, pan, focus, screen modes, AI copilot, presenter notes)
- **Hindi** (Devanagari script + localized numerals `०-९`)
- **Bengali** (Bengali script + localized numerals `০-৯`)
- **Hinglish & Bengali-English mixed sentences**
- **Multi-step instructions** (`"Go to slide 5 and explain it"`, `"Explain the next slide"`, `"Go back and explain the diagram"`)
- **Ambiguous utterances** (`"Move it there"`, `"Show that one"`, `"Change this"`, `"Do something"`)
- **Negations & self-corrections** (`"Don't go to the next slide"`, `"Abhi band mat karo"`, `"Go to slide 5, wait no, slide 6"`)
- **ASR noise tolerance** (`"nex slide please"`, `"previous lied"`, `"black sheen"`, `"explin this slide diagram"`, `"create speaker nots"`)
- **Conversational turns & follow-ups** (`"Hello SlidePilot"`, `"Thank you"`, `"What are its limitations?"`, `"Explain more about this"`)

---

## 2. Measured Local NLU Results

Run command: `node --test tests/unit/nlu-engine.test.mjs tests/unit/command-nlp.test.mjs`

| Metric | Measured Result |
|---|---|
| **Dataset Size** | 119 utterances |
| **Intent Accuracy** | **100.0%** |
| **Macro Precision** | **100.0%** |
| **Macro Recall** | **100.0%** |
| **Macro F1 Score** | **1.000** |
| **Multilingual Language-Family Accuracy** | **97.3%** (across Hindi / Hinglish / Bengali / Banglish subsets) |
| **Unsafe False Executions (Ambiguous + Negated)** | **0** |
| **Average Local Classification + Planning Latency** | **0.593 ms** |

---

## 3. Verified Functional & E2E Behaviors

1. **Multi-Turn Context & Comparison:** Tested resolving `"it"` and `"compare this with the previous topic"` across slides 3 and 4 without duplicating user/assistant messages.
2. **Action Planner Validation:** Verified non-existent slides (`Go to slide 99` on a 5-slide deck) are rejected with clear error reasons, slide-1 backward navigation stops cleanly at boundary, end-presentation asks confirmation before stopping, and disconnected controller failures are surfaced honestly.
3. **Browser E2E (`tests/e2e/app.spec.mjs`):** Verified **AI Copilot** NLU Debug badge (`Intent: CLARIFICATION`), clarification response on `"Move it there"`, negation blocking on `"Don't go to the next slide"`, and shared Voice/Text command execution (`#voiceTextInput` with `"Agla slide dikhao"`).

---

## 4. Known Limitations

- **Browser `SpeechRecognition` Engine Variance:** Web Speech recognition support for `hi-IN` and `bn-IN` varies by browser and OS; SlidePilot displays a clear fallback notice on `language-not-supported` and lets presenters type or edit transcripts directly through the exact same NLU pipeline.
- **LLM Escalation Outside Core Dataset:** Free-form out-of-domain questions or deeply ambiguous phrasing beyond deterministic semantic frames rely on the user's configured free AI provider (`Ollama`, `Gemini`, `Groq`, or `OpenRouter :free`); in offline mode without any configured LLM, the local BM25 extractive fallback answers strictly from extracted slide text and notes.
- **No Dedicated Always-On Acoustic Wake-Word Model:** Browser Web Speech requires active listening; `"Hey SlidePilot"` operates as an explicit prefix gate during manual/continuous listening sessions rather than a native DSP keyword spotter.
