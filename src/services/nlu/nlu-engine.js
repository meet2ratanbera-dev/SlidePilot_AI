import { classifyIntent, INTENT_CATEGORIES } from './intent-classifier.js';
import { createConversationManager } from './conversation-manager.js';
import { buildActionPlan, DEFAULT_CONFIDENCE_THRESHOLDS } from './action-planner.js';

const LOCALIZED_REPLIES = {
  en: {
    greeting: slide => `Hello! I'm ready to assist you on slide ${slide}. Ask me anything or tell me where to navigate.`,
    thanks: () => "You're welcome! Let me know whenever you need help with a slide or explanation.",
    goodbye: () => 'Goodbye! Best of luck with your presentation.',
    next: (slide, title) => `Sure! Moving to slide ${slide}${title ? ` — ${title}` : ''}.`,
    prev: (slide, title) => `Going back to slide ${slide}${title ? ` — ${title}` : ''}.`,
    goto: (slide, title) => `We're now on slide ${slide}${title ? ` — ${title}` : ''}.`,
    first: title => `Back at the beginning on slide 1${title ? ` — ${title}` : ''}.`,
    last: (slide, title) => `Jumped to the final slide (slide ${slide})${title ? ` — ${title}` : ''}.`,
    findFound: (slide, query, title) => `Opened slide ${slide}${title ? ` (${title})` : ''} matching "${query}".`,
    findMissing: query => `I couldn't find a slide matching "${query}" in this presentation.`,
    paused: () => 'Presentation paused for your audience.',
    resumed: () => 'Resuming the presentation.',
    blackScreen: () => 'Audience screen set to black.',
    whiteScreen: () => 'Audience screen set to white.',
    normalScreen: () => 'Restored slide view on the projector.',
    ended: () => 'Presentation ended.',
    started: () => 'Presentation started.',
    laser: () => 'Laser pointer updated.',
    pen: (colorName = '') => colorName ? `Pen colour changed to ${colorName}.` : 'Pen activated.',
    highlighter: (colorName = '') => colorName ? `Highlight colour changed to ${colorName}.` : 'Highlighter activated.',
    eraser: () => 'Eraser activated.',
    penWidth: (toolLabel = 'Pen', increased = true) => `${toolLabel} thickness ${increased ? 'increased' : 'decreased'}.`,
    spotlight: () => 'Spotlight mode updated.',
    clearAnnotations: () => 'Cleared all annotations.',
    zoomIn: () => 'Zoom increased.',
    zoomOut: () => 'Zoom decreased.',
    zoomReset: () => 'Zoom reset.',
    pan: () => 'Adjusted slide pan view.',
    focusImage: () => 'Focused on the visual element on this slide.',
    micMuted: () => 'Microphone muted.',
    micUnmuted: () => 'Microphone unmuted.',
    openSettings: () => 'Opening settings.',
    showControls: () => 'Showing presentation controls.',
    notes: slide => `Generated updated speaker notes for slide ${slide}.`,
    historyBack: slide => `Returned to slide ${slide}.`,
  },
  hi: {
    greeting: slide => `नमस्ते! मैं स्लाइड ${slide} पर आपकी मदद के लिए तैयार हूँ।`,
    thanks: () => 'आपका स्वागत है! जब भी जरूरत हो बताइए।',
    goodbye: () => 'अलविदा! आपकी प्रस्तुति के लिए शुभकामनाएं।',
    next: (slide, title) => `ठीक है, अगली स्लाइड (${slide}${title ? `: ${title}` : ''}) पर चलते हैं।`,
    prev: (slide, title) => `पिछली स्लाइड (${slide}${title ? `: ${title}` : ''}) पर वापस जा रहे हैं।`,
    goto: (slide, title) => `अब हम स्लाइड ${slide}${title ? ` (${title})` : ''} पर हैं।`,
    first: () => 'पहली स्लाइड पर आ गए हैं।',
    last: slide => `अंतिम स्लाइड (${slide}) पर पहुँच गए हैं।`,
    findFound: (slide, query) => `"${query}" से संबंधित स्लाइड ${slide} खोल दी है।`,
    findMissing: query => `इस प्रेजेंटेशन में "${query}" से जुड़ी कोई स्लाइड नहीं मिली।`,
    paused: () => 'प्रेजेंटेशन अस्थायी रूप से रोक दिया गया है।',
    resumed: () => 'प्रेजेंटेशन फिर से शुरू हो गया है।',
    blackScreen: () => 'स्क्रीन को काला कर दिया गया है।',
    whiteScreen: () => 'स्क्रीन को सफेद कर दिया गया है।',
    normalScreen: () => 'स्लाइड स्क्रीन वापस दिखा दी गई है।',
    ended: () => 'प्रेजेंटेशन समाप्त हो गया है।',
    notes: slide => `स्लाइड ${slide} के लिए स्पीकर नोट्स तैयार कर दिए हैं।`,
  },
  bn: {
    greeting: slide => `নমস্কার! আমি স্লাইড ${slide}-এ আপনাকে সাহায্য করতে প্রস্তুত।`,
    thanks: () => 'স্বাগতম! আর কিছু প্রয়োজন হলে বলবেন।',
    goodbye: () => 'বিদায়! আপনার প্রেজেন্টেশনের জন্য শুভকামনা।',
    next: (slide, title) => `ঠিক আছে, পরের স্লাইডে (${slide}${title ? `: ${title}` : ''}) যাচ্ছি।`,
    prev: (slide, title) => `আগের স্লাইডে (${slide}${title ? `: ${title}` : ''}) ফিরে যাচ্ছি।`,
    goto: (slide, title) => `আমরা এখন স্লাইড ${slide}${title ? ` (${title})` : ''}-এ আছি।`,
    first: () => 'প্রথম স্লাইডে চলে এসেছি।',
    last: slide => `শেষ স্লাইডে (${slide}) চলে এসেছি।`,
    findFound: (slide, query) => `"${query}" সম্পর্কিত স্লাইড ${slide} খোলা হয়েছে।`,
    findMissing: query => `এই প্রেজেন্টেশনে "${query}" বিষয়ে কোনো স্লাইড পাওয়া যায়নি।`,
    paused: () => 'প্রেজেন্টেশন সাময়িকভাবে পজ করা হয়েছে।',
    resumed: () => 'প্রেজেন্টেশন আবার চালু করা হয়েছে।',
    blackScreen: () => 'অডিয়েন্স স্ক্রিন কালো করা হয়েছে।',
    whiteScreen: () => 'অডিয়েন্স স্ক্রিন সাদা করা হয়েছে।',
    normalScreen: () => 'স্বাভাবিক স্লাইড ভিউ ফিরিয়ে আনা হয়েছে।',
    ended: () => 'প্রেজেন্টেশন শেষ হয়েছে।',
    notes: slide => `স্লাইড ${slide}-এর জন্য স্পিকার নোট তৈরি করা হয়েছে।`,
  },
};

function pickLocalePack(languageObj) {
  const family = languageObj?.family || 'en';
  return LOCALIZED_REPLIES[family] || LOCALIZED_REPLIES.en;
}

function summarizeExecutedAction(action, outcome, languageObj) {
  const pack = pickLocalePack(languageObj);
  const en = LOCALIZED_REPLIES.en;
  const slide = outcome?.current || action.page || 1;
  const title = outcome?.currentSlideTitle || '';

  switch (action.type) {
    case 'SLIDEPILOT_NAV':
      return action.delta >= 0 ? (pack.next || en.next)(slide, title) : (pack.prev || en.prev)(slide, title);
    case 'SLIDEPILOT_GOTO':
      if (action.page === 1) return (pack.first || en.first)(title);
      if (action.page === 'last') return (pack.last || en.last)(slide, title);
      return (pack.goto || en.goto)(slide, title);
    case 'SLIDEPILOT_FIND_SLIDE':
      if (outcome?.found === false) return (pack.findMissing || en.findMissing)(action.query);
      return (pack.findFound || en.findFound)(slide, action.query, title);
    case 'SLIDEPILOT_HISTORY_BACK':
      return en.historyBack(slide);
    case 'SLIDEPILOT_PAUSE':
      return action.paused ? (pack.paused || en.paused)() : (pack.resumed || en.resumed)();
    case 'SLIDEPILOT_SCREEN_MODE':
      if (action.mode === 'black') return (pack.blackScreen || en.blackScreen)();
      if (action.mode === 'white') return (pack.whiteScreen || en.whiteScreen)();
      return (pack.normalScreen || en.normalScreen)();
    case 'SLIDEPILOT_START_PRESENT':
      return en.started();
    case 'SLIDEPILOT_END_PRESENT':
      return (pack.ended || en.ended)();
    case 'SLIDEPILOT_TOGGLE_LASER':
      return en.laser();
    case 'SLIDEPILOT_TOGGLE_PEN':
      return en.pen();
    case 'SLIDEPILOT_PEN_TOOL':
      if (action.tool === 'highlighter') return en.highlighter(action.colorName || '');
      if (action.tool === 'eraser') return en.eraser();
      return en.pen(action.colorName || '');
    case 'SLIDEPILOT_PEN_WIDTH':
      return en.penWidth(action.tool === 'highlighter' ? 'Highlight' : 'Pen', (action.delta || 0) >= 0);
    case 'SLIDEPILOT_MIC':
      return action.muted ? en.micMuted() : en.micUnmuted();
    case 'SLIDEPILOT_OPEN_PAGE':
      return en.openSettings();
    case 'SLIDEPILOT_SHOW_CONTROLS':
      return en.showControls();
    case 'SLIDEPILOT_TOGGLE_SPOTLIGHT':
      return en.spotlight();
    case 'SLIDEPILOT_CLEAR_ANNOTATIONS':
      return en.clearAnnotations();
    case 'SLIDEPILOT_ZOOM':
      return action.value >= 1 ? en.zoomIn() : en.zoomOut();
    case 'SLIDEPILOT_ZOOM_RESET':
      return en.zoomReset();
    case 'SLIDEPILOT_PAN':
      return en.pan();
    case 'SLIDEPILOT_FOCUS_IMAGE':
      return en.focusImage();
    case 'SLIDEPILOT_GENERATE_NOTES':
      return (pack.notes || en.notes)(slide);
    default:
      return '';
  }
}

export function createNluEngine({
  conversationManager = createConversationManager(),
  classifyWithAi = null,
  askAiCopilot = null,
  executeAction = null,
  getPresentationState = null,
  thresholds = DEFAULT_CONFIDENCE_THRESHOLDS,
  requireEndConfirmation = true,
} = {}) {
  const executionLogs = [];

  function appendExecutionLog(entry) {
    executionLogs.unshift({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (executionLogs.length > 60) executionLogs.pop();
  }

  /**
   * Executes the full modular NLU pipeline on any voice or text input.
   */
  async function processInput(
    rawInput,
    {
      inputType = 'text',
      allowAiIntentFallback = true,
      allowGeneralQuestion = true,
      execute = true,
      skipEndConfirmation = !requireEndConfirmation,
    } = {}
  ) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const liveState = getPresentationState?.() || {};
    conversationManager.updatePresentationState(liveState);
    const mem = conversationManager.getState();

    // Stage 1-4: Normalization, Language Detection, Context check, Local Semantic Classification
    let classification = classifyIntent(rawInput, {
      preferredLanguage: mem.preferredLanguage,
      isPaused: mem.isPaused,
      isPresenting: mem.isPresenting,
      hasDeck: Boolean(liveState.hasDeck ?? mem.totalSlides > 0),
    });

    // Optional AI semantic intent escalation ONLY when local NLU is uncertain/UNKNOWN
    if (
      classification.intent === 'UNKNOWN' &&
      allowAiIntentFallback &&
      typeof classifyWithAi === 'function'
    ) {
      try {
        const aiMatch = await classifyWithAi({
          transcript: rawInput,
          currentSlide: mem.currentSlide,
          totalSlides: mem.totalSlides,
          isPaused: mem.isPaused,
          language: classification.language?.code,
          recentContext: conversationManager.getRecentHistory(4),
        });
        if (aiMatch?.action && aiMatch.action.type) {
          classification = {
            ...classification,
            intent: aiMatch.intent || aiMatch.action.type,
            confidence: Number(aiMatch.confidence || 0.8),
            actions: [aiMatch.action],
            requiredAction: aiMatch.action,
            source: 'ai-nlu',
          };
        }
      } catch {
        // Keep local classification cleanly when AI backend is unavailable
      }
    }

    // If speaking conversationally in Voice continuous mode vs explicit Text/Copilot
    if (
      classification.intent === 'UNKNOWN' &&
      allowGeneralQuestion &&
      inputType === 'text' &&
      String(rawInput || '').trim().split(/\s+/).length >= 2
    ) {
      classification = {
        ...classification,
        intent: 'GENERAL_QUESTION',
        category: INTENT_CATEGORIES.CONVERSATION,
        confidence: 0.72,
        actions: [
          {
            type: 'SLIDEPILOT_AI_COMMAND',
            mode: 'chat',
            prompt: classification.normalizedText || String(rawInput).trim(),
            language: classification.language?.code,
          },
        ],
        requiredAction: {
          type: 'SLIDEPILOT_AI_COMMAND',
          mode: 'chat',
          prompt: classification.normalizedText || String(rawInput).trim(),
        },
      };
    }

    // Stage 5-6: Context Resolution (pronouns, comparisons, follow-ups)
    const contextResolution = conversationManager.resolveContextualReferences(
      rawInput,
      { topic: classification.topic, intent: classification.intent }
    );

    const enrichedActions = (classification.actions || []).map(act => {
      if (act.type !== 'SLIDEPILOT_AI_COMMAND') return act;
      return {
        ...act,
        prompt: contextResolution.rewrittenPrompt || act.prompt || String(rawInput).trim(),
        language: classification.language?.code || mem.preferredLanguage,
        history: contextResolution.recentMessages,
      };
    });
    classification.actions = enrichedActions;

    // Stage 7-9: Confidence Evaluation, Action Planning & Validation
    const plan = buildActionPlan(
      classification,
      {
        ...mem,
        hasDeck: Boolean(liveState.hasDeck ?? mem.totalSlides > 0),
      },
      {
        thresholds,
        requireEndConfirmation: !skipEndConfirmation,
      }
    );

    conversationManager.addTurn({
      role: 'user',
      content: rawInput,
      intent: classification.intent,
      topic: classification.topic || contextResolution.resolvedTopic,
      slideNumber: mem.currentSlide,
      language: classification.language?.code,
    });

    if (plan.clearPending) conversationManager.clearPending();
    if (plan.pendingClarification) conversationManager.setPendingClarification(plan.pendingClarification);
    if (plan.pendingConfirmation) conversationManager.setPendingConfirmation(plan.pendingConfirmation);

    const pack = pickLocalePack(classification.language);
    let responseText = '';
    let spokenText = '';
    let shouldSpeakLong = false;
    const executedOutcomes = [];

    if (plan.status === 'reply') {
      if (plan.intent === 'GREETING') responseText = pack.greeting(mem.currentSlide);
      else if (plan.intent === 'THANKS') responseText = pack.thanks();
      else if (plan.intent === 'GOODBYE') responseText = pack.goodbye();
      spokenText = responseText;
    } else if (plan.status === 'clarify') {
      responseText = plan.clarificationQuestion;
      spokenText = responseText;
    } else if (plan.status === 'confirm') {
      responseText = plan.confirmQuestion;
      spokenText = responseText;
    } else if (plan.status === 'negated' || plan.status === 'cancelled') {
      responseText = plan.message;
      spokenText = responseText;
    } else if (plan.status === 'invalid' || plan.status === 'boundary' || plan.status === 'blocked' || plan.status === 'unrecognized') {
      responseText = plan.reason || plan.clarificationQuestion || 'Could you rephrase that?';
      spokenText = inputType === 'voice' && plan.status !== 'unrecognized' ? responseText : '';
    } else if (plan.status === 'execute' && execute) {
      // Stage 10: Sequential Multi-Step Execution with Honest Controller Confirmation
      const responseParts = [];
      let failed = false;

      for (const act of plan.actions) {
        if (act.type === 'SLIDEPILOT_AI_COMMAND') {
          if (typeof askAiCopilot === 'function') {
            try {
              const updatedMem = conversationManager.getState();
              const aiRes = await askAiCopilot({
                prompt: act.prompt,
                mode: act.mode || 'chat',
                language: classification.language,
                contextResolution,
                history: updatedMem.messages.slice(-7, -1),
                currentSlide: updatedMem.currentSlide,
                sourceAction: act,
              });
              const aiText = aiRes?.text || 'No response returned.';
              responseParts.push(aiText);
              executedOutcomes.push({ action: act, ok: true, aiProvider: aiRes?.provider, aiModel: aiRes?.model });
              shouldSpeakLong = aiText.length <= 220;
            } catch (err) {
              failed = true;
              responseParts.push(`I couldn't complete the AI response: ${err?.message || 'provider error'}.`);
              executedOutcomes.push({ action: act, ok: false, error: err?.message });
            }
          } else if (typeof executeAction === 'function') {
            const out = await executeAction(act);
            executedOutcomes.push({ action: act, ...(out || { ok: true }) });
            if (out?.text) responseParts.push(out.text);
          }
          continue;
        }

        if (typeof executeAction === 'function') {
          const outcome = await executeAction(act);
          const ok = outcome?.ok !== false;
          executedOutcomes.push({ action: act, ...(outcome || { ok: true }) });
          if (!ok) {
            failed = true;
            responseParts.push(outcome?.error || `Could not complete ${act.type}.`);
            break;
          }
          // Sync updated presentation state immediately so next step in a multi-step plan sees new slide!
          if (outcome?.current) {
            conversationManager.updatePresentationState({
              currentSlide: outcome.current,
              currentTopic: outcome.currentSlideTitle || '',
              isPaused: outcome.paused,
              isPresenting: outcome.isPresenting,
            });
          }
          conversationManager.setLastExecutedAction(act, outcome?.currentSlideTitle || classification.topic);
          const summary = summarizeExecutedAction(act, outcome, classification.language);
          if (summary) responseParts.push(summary);
        } else {
          // Dry-run execution tracking when no controller is attached
          executedOutcomes.push({ action: act, ok: true, dryRun: true });
          const summary = summarizeExecutedAction(act, { current: plan.projectedSlide }, classification.language);
          if (summary) responseParts.push(summary);
        }
      }

      responseText = responseParts.join('\n\n').trim() || (failed ? 'Action could not be completed.' : 'Done.');
      spokenText = failed
        ? responseText
        : executedOutcomes.some(o => o.action.type === 'SLIDEPILOT_AI_COMMAND') && !shouldSpeakLong
          ? (responseParts[0] && responseParts.length > 1 ? responseParts[0] : '')
          : responseText;
    }

    // Stage 11: Update Conversation Memory
    if (responseText && (plan.status !== 'unrecognized' || inputType === 'text')) {
      conversationManager.addTurn({
        role: 'assistant',
        content: responseText,
        intent: classification.intent,
        topic: classification.topic || contextResolution.resolvedTopic,
        slideNumber: conversationManager.getState().currentSlide,
        language: classification.language?.code,
      });
    }

    const elapsedMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    appendExecutionLog({
      inputType,
      rawInput,
      normalizedText: classification.normalizedText || '',
      intent: classification.intent,
      confidence: classification.confidence,
      entities: classification.entities || {},
      source: classification.source,
      planStatus: plan.status,
      isPresenting: Boolean(liveState.isPresenting),
      currentSlide: conversationManager.getState().currentSlide,
      ok: plan.status === 'execute' ? executedOutcomes.every(o => o.ok !== false) : null,
      latencyMs: elapsedMs,
    });

    return {
      input: rawInput,
      inputType,
      classification,
      contextResolution,
      plan,
      executedOutcomes,
      responseText,
      spokenText,
      latencyMs: elapsedMs,
    };
  }

  return {
    processInput,
    getConversationState: () => conversationManager.getState(),
    updatePresentationState: info => conversationManager.updatePresentationState(info),
    clearConversation: () => conversationManager.clear(),
    getExecutionLogs: () => [...executionLogs],
    clearExecutionLogs: () => { executionLogs.length = 0; },
    conversationManager,
  };
}
