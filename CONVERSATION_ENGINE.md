# SlidePilot AI v3.0 — Context-Aware Conversation Engine

The conversation engine (`src/services/nlu/conversation-manager.js`) gives SlidePilot AI session-scoped memory across multi-turn voice and chat interactions while keeping history compact and local-first.

---

## 1. Tracked Session State

- `messages`: Bounded sliding window (`maxMessages = 16` by default, stored locally under `slidepilot-nlu-memory` + per-presentation IndexedDB chat store).
- `currentSlide` & `previousSlide`: Updated automatically both on NLU navigation and manual Presenter Console / keyboard / smartphone remote slide changes.
- `currentTopic` & `previousTopic`: Active and prior slide titles/topics, enabling cross-slide comparison requests.
- `lastDiscussedConcept`: Tracks the topic of recent explanations so follow-ups do not lose subject focus.
- `lastAssistantResponse`, `lastIntent`, `lastAction`: Enables natural repeats and follow-up continuity.
- `preferredLanguage` & `detectedLanguage`: Tracks presenter preference and per-turn detected language.
- `pendingClarification` & `pendingConfirmation`: Remembers open questions (for medium-confidence ambiguity or destructive `END_PRESENTATION` confirmation) until resolved or cancelled.

---

## 2. Anaphora & Multi-Turn Resolution

Example verified conversation flow:

1. **User:** *"Explain slide 4."* → Moves to / reads Slide 4 (`Supervised Learning`) and records topic in memory.
2. **User:** *"Explain it more simply."* → Resolves `"it"` to `Supervised Learning` on Slide 4 and runs `SIMPLIFY_EXPLANATION`.
3. **User:** *"Give me two examples."* → Enriches prompt with active topic context (`Supervised Learning`).
4. **User:** *"Can you compare this with the previous topic?"* → Detects comparison intent and binds both `currentTopic` (`Supervised Learning`, Slide 4) and `previousTopic` (`Unsupervised Clustering`, Slide 3).

---

## 3. Confidence Gates & Safety Guarantees

Managed in `src/services/nlu/action-planner.js`:

- **High Confidence (`>= 0.75`):** Validates bounds (`1 .. totalSlides`), active projector state, and action conflicts before execution.
- **Medium Confidence (`0.48 – 0.74` or `needsClarification`):** Never guesses or executes; prompts the user with a concise clarification question (e.g., *"Do you mean the next slide, previous slide, or a specific slide number?"*).
- **Negation Safety:** Sentences like *"Don't go to the next slide"* or *"Abhi band mat karo"* return `NEGATED_COMMAND` with `actions: []`.
- **Self-Correction:** Utterances like *"Go to slide 5, wait no, slide 6"* strip the retracted prefix and execute only `Slide 6`.
- **Destructive Action Confirmation:** Stopping a live presentation requires confirmation unless skipped explicitly.
- **Honest Execution Reporting:** Post-action replies wait for `executeAction` confirmation; if the presentation controller rejects or disconnects, the assistant reports the failure instead of pretending success.
- **Context Reset:** Clicking **Clear conversation** clears both the UI chat history and the active NLU conversation manager memory (`nluEngine.clearConversation()`).
