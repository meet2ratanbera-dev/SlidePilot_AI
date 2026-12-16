const DEFAULT_MAX_MESSAGES = 16;

function safeStorageGet(key) {
  if (typeof localStorage === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function safeStorageSet(key, val) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

function safeStorageRemove(key) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function createConversationManager({ maxMessages = DEFAULT_MAX_MESSAGES, storageKey = null } = {}) {
  const initialState = () => ({
    messages: [],
    currentSlide: 1,
    previousSlide: null,
    totalSlides: 1,
    currentTopic: '',
    previousTopic: '',
    lastDiscussedConcept: '',
    lastAssistantResponse: '',
    lastIntent: null,
    lastAction: null,
    detectedLanguage: 'en-IN',
    preferredLanguage: 'en-IN',
    pendingClarification: null,
    pendingConfirmation: null,
    isPresenting: false,
    isPaused: false,
    screenMode: 'normal',
    updatedAt: new Date().toISOString(),
  });

  let state = (storageKey && safeStorageGet(storageKey)) || initialState();

  function persist() {
    state.updatedAt = new Date().toISOString();
    if (storageKey) {
      safeStorageSet(storageKey, state);
    }
  }

  function trimMessages() {
    if (state.messages.length > maxMessages) {
      state.messages = state.messages.slice(-maxMessages);
    }
  }

  function updatePresentationState({
    currentSlide,
    totalSlides,
    currentTopic,
    isPresenting,
    isPaused,
    screenMode,
    preferredLanguage,
  } = {}) {
    if (Number.isInteger(currentSlide) && currentSlide >= 1) {
      if (state.currentSlide !== currentSlide) {
        state.previousSlide = state.currentSlide;
        if (state.currentTopic && state.currentTopic !== currentTopic) {
          state.previousTopic = state.currentTopic;
        }
      }
      state.currentSlide = currentSlide;
    }
    if (Number.isInteger(totalSlides) && totalSlides >= 1) {
      state.totalSlides = totalSlides;
    }
    if (typeof currentTopic === 'string' && currentTopic.trim()) {
      state.currentTopic = currentTopic.trim();
    }
    if (typeof isPresenting === 'boolean') state.isPresenting = isPresenting;
    if (typeof isPaused === 'boolean') state.isPaused = isPaused;
    if (typeof screenMode === 'string') state.screenMode = screenMode;
    if (typeof preferredLanguage === 'string' && preferredLanguage) {
      state.preferredLanguage = preferredLanguage;
    }
    persist();
  }

  function addTurn({ role, content, intent = null, topic = '', slideNumber = state.currentSlide, language = state.detectedLanguage, meta = {} }) {
    const clean = String(content || '').trim();
    if (!clean) return;
    state.messages.push({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      role,
      content: clean,
      intent,
      slideNumber,
      language,
      timestamp: new Date().toISOString(),
      ...meta,
    });
    trimMessages();
    if (role === 'assistant') {
      state.lastAssistantResponse = clean;
    } else if (role === 'user') {
      state.detectedLanguage = language || state.detectedLanguage;
    }
    if (topic) {
      state.lastDiscussedConcept = topic;
    }
    if (intent) {
      state.lastIntent = intent;
    }
    persist();
  }

  function setLastExecutedAction(action, topic = '') {
    state.lastAction = action ? structuredClone(action) : null;
    if (topic) state.lastDiscussedConcept = topic;
    persist();
  }

  function setPendingClarification(pending) {
    state.pendingClarification = pending ? { ...pending, createdAt: Date.now() } : null;
    persist();
  }

  function setPendingConfirmation(pending) {
    state.pendingConfirmation = pending ? { ...pending, createdAt: Date.now() } : null;
    persist();
  }

  function clearPending() {
    state.pendingClarification = null;
    state.pendingConfirmation = null;
    persist();
  }

  /**
   * Resolves follow-up pronouns and shorthand references ("it", "explain more",
   * "what are its limitations", "give two examples", "compare this with previous")
   * against the active session memory.
   */
  function resolveContextualReferences(text, { topic = '', intent = null } = {}) {
    const lower = String(text || '').toLowerCase();
    const hasAnaphora =
      /\b(?:it|its|this|that|they|them|their|same|previous\s+topic|previous\s+concept|more|simpler|elaborate|continue|limitations?|disadvantages?|advantages?|benefits?|example|examples|analogies?)\b/i.test(lower) ||
      /(?:iska|iske|iski|ise|ye\s+wala|aur\s+batao|simple\s+mein|इसका|इसके|इसकी|इसे|और\s+बताओ|आसान|উদাহরণ|এটা|এটার|আরও\s+বলো|সহজ\s+করে|eta|etar|aro|sohoj)/i.test(lower);

    const activeTopic =
      topic ||
      state.lastDiscussedConcept ||
      state.currentTopic ||
      `Slide ${state.currentSlide}`;

    let rewrittenPrompt = String(text || '').trim();
    if (hasAnaphora && activeTopic && !lower.includes(activeTopic.toLowerCase())) {
      const compareMode = /\b(?:compare|difference|versus|vs|contrast)\b/i.test(lower) || /(?:तुलना|তুলনা|tulona)/i.test(lower);
      if (compareMode && (state.previousTopic || state.previousSlide)) {
        const prevRef = state.previousTopic || `Slide ${state.previousSlide}`;
        rewrittenPrompt = `${rewrittenPrompt} [Context: Compare "${state.currentTopic || activeTopic}" on Slide ${state.currentSlide} with "${prevRef}" from Slide ${state.previousSlide || Math.max(1, state.currentSlide - 1)}.]`;
      } else {
        rewrittenPrompt = `${rewrittenPrompt} [Context: Referring to "${activeTopic}" on Slide ${state.currentSlide}.]`;
      }
    }

    return {
      hasContextualReference: hasAnaphora,
      resolvedTopic: activeTopic,
      previousTopic: state.previousTopic || (state.previousSlide ? `Slide ${state.previousSlide}` : ''),
      rewrittenPrompt,
      recentMessages: state.messages.slice(-8),
      recentContextText: state.messages
        .slice(-4)
        .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 180)}`)
        .join('\n'),
    };
  }

  function clear() {
    const lang = state.preferredLanguage;
    const slide = state.currentSlide;
    const total = state.totalSlides;
    state = initialState();
    state.preferredLanguage = lang;
    state.currentSlide = slide;
    state.totalSlides = total;
    if (storageKey) safeStorageRemove(storageKey);
  }

  return {
    getState: () => structuredClone(state),
    getRecentHistory: (limit = 8) => state.messages.slice(-limit),
    updatePresentationState,
    addTurn,
    setLastExecutedAction,
    setPendingClarification,
    setPendingConfirmation,
    clearPending,
    resolveContextualReferences,
    clear,
  };
}
