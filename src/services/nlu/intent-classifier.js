import { normalizeUtterance, parseMultilingualNumber } from './language-detector.js';

export const INTENT_CATEGORIES = {
  PRESENTATION_NAVIGATION: 'PRESENTATION_NAVIGATION',
  PRESENTATION_CONTROL: 'PRESENTATION_CONTROL',
  PRESENTATION_INFORMATION: 'PRESENTATION_INFORMATION',
  CONVERSATION: 'CONVERSATION',
  PRESENTER_ASSISTANCE: 'PRESENTER_ASSISTANCE',
};

const ONES_WORDS =
  '(?:\\d+|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth|eleven|eleventh|twelve|twelfth|thirteen|thirteenth|fourteen|fourteenth|fifteen|fifteenth|sixteen|sixteenth|seventeen|seventeenth|eighteen|eighteenth|nineteen|nineteenth|ek|do|teen|char|paanch|panch|chhah|saat|aath|nau|das|dui|tin|chhoy|sat|aat|noy|dosh|pahla|pehla|doosra|dusra|teesra|prothom|dwitiyo|tritiyo|এক|দুই|তিন|চার|পাঁচ|ছয়|ছয়|সাত|आठ|নয়|নয়|দশ|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस)';
const TENS_WORDS = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const NUMBER_PATTERN = `(${TENS_WORDS}[-\\s]+(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)|${ONES_WORDS}|${TENS_WORDS})`;

function boundedLevenshtein(a, b) {
  if (a === b) return 0;
  if (!a || !b) return Math.max(a?.length || 0, b?.length || 0);
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? dp[j - 1] : 1 + Math.min(dp[j - 1], dp[j], prev);
      dp[j - 1] = prev;
      prev = temp;
    }
    dp[b.length] = prev;
  }
  return dp[b.length];
}

function hasFuzzyToken(tokens, target) {
  if (tokens.includes(target)) return true;
  if (target.length < 5) return false;
  return tokens.some(tok => tok.length >= 4 && boundedLevenshtein(tok, target) <= 1);
}

const COLOR_HEX_MAP = {
  red: '#f43f5e',
  crimson: '#f43f5e',
  rose: '#f43f5e',
  pink: '#f43f5e',
  blue: '#38bdf8',
  sky: '#38bdf8',
  cyan: '#38bdf8',
  yellow: '#facc15',
  amber: '#facc15',
  gold: '#facc15',
  green: '#34d399',
  emerald: '#34d399',
  purple: '#c084fc',
  violet: '#c084fc',
  orange: '#fb923c',
  white: '#f8fafc',
  black: '#0f172a',
};

function extractColorEntity(cmd) {
  const tokens = String(cmd || '').toLowerCase().split(/\s+/);
  for (const tok of tokens) {
    if (COLOR_HEX_MAP[tok]) {
      return { name: tok, hex: COLOR_HEX_MAP[tok] };
    }
  }
  return null;
}

function hasAnyPhrase(text, phrases) {
  return phrases.some(phrase => {
    if (/[^\x00-\x7F]/.test(phrase)) return text.includes(phrase);
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(?:^|\\b)${escaped}(?:\\b|$)`, 'i').test(text);
  });
}

function extractTargetSlide(text) {
  const patterns = [
    new RegExp(`(?:^|\\s)(?:slide|page|slajd)\\s+(?:number\\s+|no\\s+)?${NUMBER_PATTERN}(?:\\s|$)`, 'i'),
    new RegExp(`(?:^|\\s)(?:the\\s+)?${NUMBER_PATTERN}\\s+(?:slide|page|one)(?:\\s|$)`, 'i'),
    new RegExp(`(?:^|\\s)${NUMBER_PATTERN}\\s*(?:নম্বর|নং|नंबर|no\\.?)`, 'i'),
    new RegExp(`(?:स्लाइड|স্লাইড)\\s*(?:नंबर|নম্বর)?\\s*${NUMBER_PATTERN}`, 'i'),
    new RegExp(`\\b(?:go\\s+to|jump\\s+to|open|show|switch\\s+to|move\\s+to|take\\s+me\\s+to|on|at)\\s+(?:the\\s+)?${NUMBER_PATTERN}(?:\\s+(?:slide|page|one))?\\b`, 'i'),
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) {
      const parsed = parseMultilingualNumber(m[1]);
      if (parsed) return parsed;
    }
  }
  return null;
}

function extractRelativeOffset(text) {
  const regex = new RegExp(
    `\\b(?:move|go|step|jump|skip|advance|back)\\s+(back|backward|backwards|previous|forward|ahead|next)\\s+(?:by\\s+)?${NUMBER_PATTERN}\\s+(?:slides?|pages?)\\b`,
    'i'
  );
  const m = text.match(regex);
  if (m) {
    const count = parseMultilingualNumber(m[2]);
    if (count) {
      const isBack = ['back', 'backward', 'backwards', 'previous'].includes(m[1].toLowerCase());
      return isBack ? -count : count;
    }
  }
  return null;
}

function extractTopicQuery(text) {
  const patterns = [
    /\b(?:find|locate|search|open|show|display|jump\s+to|go\s+to|take\s+me\s+to|switch\s+to|bring\s+up|revisit)\s+(?:the\s+)?(?:slide|page|part|section)?\s*(?:about|on|for|regarding|discussing|covering|with)\s+(.+)$/i,
    /\b(?:open|show|display|find|jump\s+to|switch\s+to|go\s+to|take\s+me\s+to|bring\s+up|navigate\s+to)\s+(?:me\s+|the\s+)?(.+?)\s+(?:slide|page|section)\b/i,
    /\b(?:find|open|show|take\s+me\s+to|jump\s+to|switch\s+to|bring\s+up|navigate\s+to)\s+(?:me\s+)?(?:the\s+)?(.+)$/i,
    /\b(?:explain|what\s+is|tell\s+me\s+about|describe|teach\s+me)\s+(?:the\s+)?(?:topic\s+of\s+)?(.+)$/i,
  ];
  const stopWords = /^(?:the|a|an|this|that|it|slide|page|current|next|previous|deck|presentation|diagram|chart|in simple.*|more simply.*|mein|me|ke bare|about|কোথায়|কোথায়|স্লাইড|स्लाइड)$/i;

  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/\b(?:please|slide|page|in\s+simple\s+(?:english|language|words|terms)|simply|for\s+me|right\s+now)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 2 && !stopWords.test(cleaned) && !parseMultilingualNumber(cleaned)) {
        return cleaned;
      }
    }
  }
  return '';
}

function mapActionObject(intent, entities = {}, language = 'en-IN') {
  switch (intent) {
    case 'NEXT_SLIDE':
      return { type: 'SLIDEPILOT_NAV', delta: 1 };
    case 'PREVIOUS_SLIDE':
      return { type: 'SLIDEPILOT_NAV', delta: -1 };
    case 'NAV_OFFSET':
      return { type: 'SLIDEPILOT_NAV', delta: entities.delta || 1 };
    case 'FIRST_SLIDE':
      return { type: 'SLIDEPILOT_GOTO', page: 1 };
    case 'LAST_SLIDE':
      return { type: 'SLIDEPILOT_GOTO', page: 'last' };
    case 'GO_TO_SLIDE':
      return { type: 'SLIDEPILOT_GOTO', page: entities.targetSlide };
    case 'FIND_SLIDE':
      return { type: 'SLIDEPILOT_FIND_SLIDE', query: entities.topic || '' };
    case 'HISTORY_BACK':
      return { type: 'SLIDEPILOT_HISTORY_BACK' };
    case 'ZOOM_IN':
      return { type: 'SLIDEPILOT_ZOOM', value: 1.25 };
    case 'ZOOM_OUT':
      return { type: 'SLIDEPILOT_ZOOM', value: 0.8 };
    case 'ZOOM_RESET':
      return { type: 'SLIDEPILOT_ZOOM_RESET' };
    case 'PAN_VIEW':
      return { type: 'SLIDEPILOT_PAN', x: entities.panX || 0, y: entities.panY || 0 };
    case 'FOCUS_IMAGE':
      return { type: 'SLIDEPILOT_FOCUS_IMAGE', page: entities.targetSlide || null };
    case 'START_PRESENTATION':
      return { type: 'SLIDEPILOT_START_PRESENT' };
    case 'PAUSE_PRESENTATION':
      return { type: 'SLIDEPILOT_PAUSE', paused: true };
    case 'RESUME_PRESENTATION':
      return { type: 'SLIDEPILOT_PAUSE', paused: false };
    case 'END_PRESENTATION':
      return { type: 'SLIDEPILOT_END_PRESENT' };
    case 'BLACK_SCREEN':
      return { type: 'SLIDEPILOT_SCREEN_MODE', mode: 'black' };
    case 'WHITE_SCREEN':
      return { type: 'SLIDEPILOT_SCREEN_MODE', mode: 'white' };
    case 'NORMAL_SCREEN':
      return { type: 'SLIDEPILOT_SCREEN_MODE', mode: 'normal' };
    case 'TOGGLE_LASER':
      return { type: 'SLIDEPILOT_TOGGLE_LASER' };
    case 'TOGGLE_PEN':
      if (entities.color) {
        return {
          type: 'SLIDEPILOT_PEN_TOOL',
          active: true,
          tool: 'freehand',
          color: entities.color,
          colorName: entities.colorName,
        };
      }
      return { type: 'SLIDEPILOT_TOGGLE_PEN' };
    case 'ACTIVATE_HIGHLIGHTER':
      return {
        type: 'SLIDEPILOT_PEN_TOOL',
        active: true,
        tool: 'highlighter',
        ...(entities.color ? { color: entities.color, colorName: entities.colorName } : {}),
      };
    case 'ACTIVATE_ERASER':
      return { type: 'SLIDEPILOT_PEN_TOOL', active: true, tool: 'eraser' };
    case 'SET_PEN_WIDTH':
      return {
        type: 'SLIDEPILOT_PEN_WIDTH',
        delta: entities.widthDelta || 2,
        ...(entities.tool ? { tool: entities.tool } : {}),
      };
    case 'TOGGLE_SPOTLIGHT':
      return { type: 'SLIDEPILOT_TOGGLE_SPOTLIGHT' };
    case 'CLEAR_ANNOTATIONS':
      return { type: 'SLIDEPILOT_CLEAR_ANNOTATIONS' };
    case 'MUTE_MIC':
      return { type: 'SLIDEPILOT_MIC', muted: true };
    case 'UNMUTE_MIC':
      return { type: 'SLIDEPILOT_MIC', muted: false };
    case 'OPEN_SETTINGS':
      return { type: 'SLIDEPILOT_OPEN_PAGE', page: 'settingsPage' };
    case 'SHOW_CONTROLS':
      return { type: 'SLIDEPILOT_SHOW_CONTROLS' };
    case 'REPEAT_LAST':
      return { type: 'SLIDEPILOT_REPEAT_LAST' };
    case 'GENERATE_SPEAKER_NOTES':
      return { type: 'SLIDEPILOT_GENERATE_NOTES', ...(entities.noteStyle && entities.noteStyle !== 'short' ? { style: entities.noteStyle } : {}) };
    case 'EXPLAIN_CURRENT_SLIDE':
      return {
        type: 'SLIDEPILOT_AI_COMMAND',
        mode: entities.deliveryMode || 'explain',
        prompt: entities.prompt || 'Explain the current slide in clear language.',
        language,
      };
    case 'SIMPLIFY_EXPLANATION':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'simple_english', prompt: entities.prompt || 'Explain this more simply for beginners.', language };
    case 'SUMMARIZE_CURRENT_SLIDE':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'summarize', prompt: entities.prompt || 'Summarize the current slide concisely.', language };
    case 'EXPLAIN_DIAGRAM':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'diagram', prompt: entities.prompt || 'Explain the diagram on this slide.', language };
    case 'EXPLAIN_CHART':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'diagram', prompt: entities.prompt || 'Explain the chart or visual data on this slide.', language };
    case 'SUMMARIZE_PRESENTATION':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'deck_summary', prompt: entities.prompt || 'Summarize the entire presentation.', language };
    case 'EXPLAIN_TOPIC':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'chat', prompt: entities.prompt || `Explain ${entities.topic || 'this topic'}`, language };
    case 'FIND_INFORMATION':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'find', prompt: entities.prompt || 'Find this information in the presentation.', language };
    case 'COMPARE_TOPICS':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'chat', prompt: entities.prompt || 'Compare the current topic with the previous topic.', language };
    case 'SUGGEST_EXAMPLES':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'related', prompt: entities.prompt || 'Give practical real-world examples.', language };
    case 'GENERATE_QUESTIONS':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'questions', prompt: entities.prompt || 'Generate audience and viva questions.', language };
    case 'IDENTIFY_KEY_POINTS':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'keypoints', prompt: entities.prompt || 'Identify the key takeaways.', language };
    case 'FOLLOW_UP_QUESTION':
    case 'GENERAL_QUESTION':
      return { type: 'SLIDEPILOT_AI_COMMAND', mode: 'chat', prompt: entities.prompt || '', language };
    default:
      return null;
  }
}

function categoryForIntent(intent) {
  if ([
    'NEXT_SLIDE', 'PREVIOUS_SLIDE', 'NAV_OFFSET', 'FIRST_SLIDE', 'LAST_SLIDE',
    'GO_TO_SLIDE', 'FIND_SLIDE', 'HISTORY_BACK', 'ZOOM_IN', 'ZOOM_OUT',
    'ZOOM_RESET', 'PAN_VIEW', 'FOCUS_IMAGE',
  ].includes(intent)) {
    return INTENT_CATEGORIES.PRESENTATION_NAVIGATION;
  }
  if ([
    'START_PRESENTATION', 'PAUSE_PRESENTATION', 'RESUME_PRESENTATION',
    'END_PRESENTATION', 'BLACK_SCREEN', 'WHITE_SCREEN', 'NORMAL_SCREEN',
    'TOGGLE_LASER', 'TOGGLE_PEN', 'ACTIVATE_HIGHLIGHTER', 'ACTIVATE_ERASER',
    'SET_PEN_WIDTH', 'TOGGLE_SPOTLIGHT', 'CLEAR_ANNOTATIONS', 'REPEAT_LAST',
    'MUTE_MIC', 'UNMUTE_MIC', 'OPEN_SETTINGS', 'SHOW_CONTROLS',
  ].includes(intent)) {
    return INTENT_CATEGORIES.PRESENTATION_CONTROL;
  }
  if ([
    'EXPLAIN_CURRENT_SLIDE', 'SUMMARIZE_CURRENT_SLIDE', 'EXPLAIN_DIAGRAM',
    'EXPLAIN_CHART', 'EXPLAIN_TOPIC', 'SUMMARIZE_PRESENTATION', 'FIND_INFORMATION', 'COMPARE_TOPICS',
  ].includes(intent)) {
    return INTENT_CATEGORIES.PRESENTATION_INFORMATION;
  }
  if ([
    'GENERATE_SPEAKER_NOTES', 'SUGGEST_EXAMPLES', 'SIMPLIFY_EXPLANATION',
    'GENERATE_QUESTIONS', 'IDENTIFY_KEY_POINTS',
  ].includes(intent)) {
    return INTENT_CATEGORIES.PRESENTER_ASSISTANCE;
  }
  return INTENT_CATEGORIES.CONVERSATION;
}

function classifyClause(clauseText, norm, context = {}) {
  const text = clauseText.trim();
  const cmd = text
    .toLowerCase()
    .replace(/[’'?!.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = cmd.split(/\s+/).filter(Boolean);
  const langCode = norm.language?.code || 'en-IN';
  const isPaused = Boolean(context.isPaused);
  const isPresenting = Boolean(context.isPresenting);
  const hasDeck = Boolean(context.hasDeck);

  // Ambiguous / underspecified utterances ("Move it there", "Show that one", "Change this")
  if (
    /^(?:move|put|take|go|bring|open|show|change|do)\s+(?:it|this|that)(?:\s+(?:there|here|one|now))?$/i.test(cmd) ||
    /^(?:next|back|there|that one|this one)\s*\??$/i.test(cmd) && cmd === 'there'
  ) {
    return {
      intent: 'CLARIFICATION',
      category: INTENT_CATEGORIES.CONVERSATION,
      confidence: 0.56,
      needsClarification: true,
      clarificationQuestion: 'Do you mean the next slide, previous slide, or a specific slide number?',
      entities: {},
      targetSlide: null,
      topic: '',
    };
  }

  if (cmd === 'move it there' || /^(?:do|show|open)\s+something$/i.test(cmd)) {
    return {
      intent: 'CLARIFICATION',
      category: INTENT_CATEGORIES.CONVERSATION,
      confidence: 0.52,
      needsClarification: true,
      clarificationQuestion: 'Could you clarify which slide or action you would like?',
      entities: {},
      targetSlide: null,
      topic: '',
    };
  }

  // Greeting / Thanks / Goodbye
  if (/^(?:hi|hello|hey|good morning|good afternoon|good evening|namaste|nomoshkar|নমস্কার|नमस्ते)(?:\s+slidepilot)?$/i.test(cmd)) {
    return { intent: 'GREETING', category: INTENT_CATEGORIES.CONVERSATION, confidence: 0.94, entities: {}, targetSlide: null, topic: '' };
  }
  if (/^(?:thanks|thank you|thank you so much|thx|dhanyavaad|dhanyawad|shukriya|dhonnobad|ধন্যবাদ|धन्यवाद)(?:\s+slidepilot)?$/i.test(cmd)) {
    return { intent: 'THANKS', category: INTENT_CATEGORIES.CONVERSATION, confidence: 0.94, entities: {}, targetSlide: null, topic: '' };
  }
  if (/^(?:bye|goodbye|see you|alvida|খোদা হাফেজ|বিদায়|अलविदा)$/i.test(cmd)) {
    return { intent: 'GOODBYE', category: INTENT_CATEGORIES.CONVERSATION, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }

  // Confirmations for pending dialog
  if (/^(?:yes|yeah|yep|confirm|confirmed|sure|ok|okay|do it|proceed|haan|ha|ji|हाँ|हां|হ্যাঁ|হ্যা|thikaase)$/i.test(cmd)) {
    return { intent: 'CONFIRMATION_YES', category: INTENT_CATEGORIES.CONVERSATION, confidence: 0.9, entities: {}, targetSlide: null, topic: '' };
  }
  if (/^(?:no|nope|cancel|dont|don't|stop|never mind|mat karo|nahi|ना|নাহ|না|বাদ দাও)$/i.test(cmd)) {
    return { intent: 'CONFIRMATION_NO', category: INTENT_CATEGORIES.CONVERSATION, confidence: 0.9, entities: {}, targetSlide: null, topic: '' };
  }

  // --- Presenter Assistance & Information ---
  if (hasAnyPhrase(cmd, [
    'generate speaker notes', 'create speaker notes', 'write speaker notes', 'make speaker notes',
    'prepare notes for this slide', 'speaker notes banao', 'speaker notes likho',
    'स्पीकर नोट्स बनाओ', 'स्पीकर नोट्स लिखो', 'স্পিকার নোট বানাও', 'স্পিকার নোট তৈরি করো',
    'notes dao', 'note dao', 'speaker note dao',
  ])) {
    const noteStyle = hasAnyPhrase(cmd, ['detailed', 'long']) ? 'detailed' : hasAnyPhrase(cmd, ['simple', 'easy']) ? 'simple' : 'short';
    return {
      intent: 'GENERATE_SPEAKER_NOTES',
      category: INTENT_CATEGORIES.PRESENTER_ASSISTANCE,
      confidence: 0.93,
      entities: { noteStyle },
      targetSlide: null,
      topic: '',
    };
  }

  if (hasAnyPhrase(cmd, [
    'explain it more simply', 'make it simpler', 'explain more simply', 'simplify this', 'simplify explanation',
    'simple english', 'in simple language', 'easy terms', 'easy language', 'for beginners', 'asan bhasha', 'aasan bhasha',
    'simple language mein', 'simple mein explain', 'sohoj kore', 'sahaj kore', 'sohoj bhashay',
    'आसान भाषा', 'सरल भाषा', 'সহজ ভাষায়', 'সহজ করে',
  ]) && !hasAnyPhrase(cmd, ['entire presentation', 'whole presentation', 'all slides'])) {
    const target = extractTargetSlide(cmd);
    const entities = { prompt: text, targetSlide: target };
    return {
      intent: 'SIMPLIFY_EXPLANATION',
      category: INTENT_CATEGORIES.PRESENTER_ASSISTANCE,
      confidence: 0.91,
      entities,
      targetSlide: target,
      topic: '',
    };
  }

  if (
    /\b(?:give|suggest|share|show|provide)\b.*\bexamples?\b/i.test(cmd) ||
    hasAnyPhrase(cmd, ['example do', 'udaharan', 'udaran', 'उदाहरण', 'উদাহরণ'])
  ) {
    return {
      intent: 'SUGGEST_EXAMPLES',
      category: INTENT_CATEGORIES.PRESENTER_ASSISTANCE,
      confidence: 0.91,
      entities: { prompt: text },
      targetSlide: null,
      topic: '',
    };
  }

  if (hasAnyPhrase(cmd, [
    'generate questions', 'possible questions', 'audience questions', 'viva questions',
    'quiz me', 'ask me questions', 'question banao', 'প্রশ্ন তৈরি', 'सवाल बनाओ',
  ])) {
    return {
      intent: 'GENERATE_QUESTIONS',
      category: INTENT_CATEGORIES.PRESENTER_ASSISTANCE,
      confidence: 0.9,
      entities: { prompt: text },
      targetSlide: null,
      topic: '',
    };
  }

  if (hasAnyPhrase(cmd, [
    'key points', 'key takeaways', 'main points', 'important points', 'highlights of this slide',
    'what should i highlight', 'mukhya bindu', 'মূল পয়েন্ট', 'मुख्य बिंदु',
  ])) {
    return {
      intent: 'IDENTIFY_KEY_POINTS',
      category: INTENT_CATEGORIES.PRESENTER_ASSISTANCE,
      confidence: 0.9,
      entities: { prompt: text },
      targetSlide: null,
      topic: '',
    };
  }

  if (hasAnyPhrase(cmd, ['compare this', 'compare with previous', 'difference between', 'contrast with', 'तुलना', 'তুলনা', 'tulona'])) {
    return {
      intent: 'COMPARE_TOPICS',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.89,
      entities: { prompt: text },
      targetSlide: null,
      topic: 'comparison',
    };
  }

  if (
    hasAnyPhrase(cmd, [
      'summarize the presentation', 'summarize presentation', 'summarize entire presentation',
      'summarize whole presentation', 'summarize entire deck', 'summarize whole deck',
      'presentation summary', 'overall summary', 'deck summary',
      'पूरी प्रेजेंटेशन', 'पूरा प्रेजेंटेशन', 'পুরো প্রেজেন্টেশন',
    ]) ||
    ((hasFuzzyToken(tokens, 'summarize') || hasFuzzyToken(tokens, 'summarise') || hasAnyPhrase(cmd, ['summary'])) &&
      hasAnyPhrase(cmd, ['entire presentation', 'whole presentation', 'entire deck', 'whole deck', 'all slides', 'overall']))
  ) {
    return {
      intent: 'SUMMARIZE_PRESENTATION',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.92,
      entities: { prompt: text },
      targetSlide: null,
      topic: '',
    };
  }

  if (hasFuzzyToken(tokens, 'diagram') || hasFuzzyToken(tokens, 'flowchart') || hasFuzzyToken(tokens, 'architecture') && hasAnyPhrase(cmd, ['explain', 'what', 'samjhao', 'bujhao', 'समझाओ', 'বোঝাও'])) {
    const isFocusOnly = hasAnyPhrase(cmd, ['focus', 'zoom', 'magnify']) && !hasAnyPhrase(cmd, ['explain', 'what is', 'describe', 'samjhao', 'bujhao']);
    if (!isFocusOnly && hasAnyPhrase(cmd, ['explain', 'what is', 'what does', 'describe', 'tell me', 'samjhao', 'batao', 'bujhao', 'समझाओ', 'বোঝাও', 'ব্যাখ্যা'])) {
      const target = extractTargetSlide(cmd);
      return {
        intent: 'EXPLAIN_DIAGRAM',
        category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
        confidence: 0.91,
        entities: { prompt: text, targetSlide: target },
        targetSlide: target,
        topic: 'diagram',
      };
    }
  }

  if (hasAnyPhrase(cmd, ['chart', 'graph', 'plot', 'figure']) && hasAnyPhrase(cmd, ['explain', 'what', 'describe', 'read', 'interpret', 'samjhao', 'bujhao', 'समझाओ', 'বোঝাও'])) {
    const target = extractTargetSlide(cmd);
    return {
      intent: 'EXPLAIN_CHART',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.9,
      entities: { prompt: text, targetSlide: target },
      targetSlide: target,
      topic: 'chart',
    };
  }

  if (hasFuzzyToken(tokens, 'summarize') || hasFuzzyToken(tokens, 'summarise') || hasAnyPhrase(cmd, ['summary of this slide', 'short summary', 'recap this slide', 'संक्षेप', 'সারসংক্ষেপ'])) {
    const target = extractTargetSlide(cmd);
    return {
      intent: 'SUMMARIZE_CURRENT_SLIDE',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.91,
      entities: { prompt: text, targetSlide: target },
      targetSlide: target,
      topic: '',
    };
  }

  if (
    !hasAnyPhrase(cmd, ['explain more', 'tell me more', 'elaborate']) &&
    (hasAnyPhrase(cmd, [
      'explain this slide', 'explain current slide', 'explain the slide', 'explain slide',
      'what does this slide mean', 'what is on this slide', 'walk me through this slide',
      'इस स्लाइड को', 'यह स्लाइड समझाओ', 'स्लाइड समझाओ',
      'এই স্লাইডটা', 'এই স্লাইডটি', 'স্লাইড বুঝিয়ে', 'বোঝাও',
      'slide samjhao', 'ye slide batao', 'is slide ko', 'ei slide ta bujhao',
      'what should i explain next', 'how should i explain', 'suggest explanation',
    ]) ||
    (hasFuzzyToken(tokens, 'explain') && hasAnyPhrase(cmd, ['slide', 'it', 'this', 'that', 'स्लाइड', 'স্লাইড'])))
  ) {
    const target = extractTargetSlide(cmd);
    return {
      intent: 'EXPLAIN_CURRENT_SLIDE',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.92,
      entities: {
        prompt: text,
        targetSlide: target,
        deliveryMode: hasAnyPhrase(cmd, ['what should i explain', 'how should i explain', 'suggest explanation']) ? 'delivery' : undefined,
      },
      targetSlide: target,
      topic: '',
    };
  }

  const askAiMatch = cmd.match(/\b(?:ask\s+ai|ask\s+slidepilot)\s+(?:about\s+)?(.+)$/i);
  if (askAiMatch?.[1]) {
    return {
      intent: 'EXPLAIN_TOPIC',
      category: INTENT_CATEGORIES.PRESENTATION_INFORMATION,
      confidence: 0.9,
      entities: { prompt: askAiMatch[1].trim(), topic: askAiMatch[1].trim() },
      targetSlide: null,
      topic: askAiMatch[1].trim(),
    };
  }

  // --- Presentation Control ---
  if (hasAnyPhrase(cmd, [
    'end presentation', 'end the presentation', 'stop presentation', 'stop the presentation',
    'close presentation', 'finish presentation', 'stop presenting', 'wrap up presentation',
    'exit presentation', 'exit presentation mode', 'leave presentation mode', 'quit presentation',
    'end slideshow', 'end the slideshow', 'stop slideshow', 'stop the slideshow', 'exit slideshow',
    'प्रस्तुति समाप्त', 'प्रेजेंटेशन बंद करो', 'প্রেজেন্টেশন শেষ', 'presentation band karo', 'presentation bondho koro',
  ])) {
    return { intent: 'END_PRESENTATION', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }

  if (hasAnyPhrase(cmd, [
    'start presentation', 'start the presentation', 'begin presentation', 'begin the presentation',
    'start presenting', 'begin presenting', 'launch presentation', 'enter presentation mode',
    'start slideshow', 'start the slideshow', 'begin slideshow',
    'go live', 'प्रेजेंटेशन शुरू करो', 'প্রেজেন্টেশন শুরু', 'presentation shuru karo',
  ])) {
    return { intent: 'START_PRESENTATION', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }

  if (hasAnyPhrase(cmd, ['black screen', 'make the screen black', 'make screen black', 'blackout', 'black out screen', 'কালো স্ক্রিন', 'स्क्रीन काली'])) {
    return { intent: 'BLACK_SCREEN', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['white screen', 'make the screen white', 'make screen white', 'whiteout', 'সাদা স্ক্রিন', 'स्क्रीन सफेद'])) {
    return { intent: 'WHITE_SCREEN', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }

  if (hasAnyPhrase(cmd, [
    'resume presentation', 'unpause presentation', 'resume where we stopped', 'continue the presentation',
    'continue presentation', 'bring back presentation', 'show presentation again', 'unpause',
    'फिर से शुरू', 'আবার শুরু', 'wapas chalu',
  ]) || (isPaused && hasAnyPhrase(cmd, ['resume', 'continue', 'carry on', 'keep going', 'bring back', 'show again', 'show the slides again']))) {
    return { intent: 'RESUME_PRESENTATION', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.91, entities: {}, targetSlide: null, topic: '' };
  }

  if (hasAnyPhrase(cmd, [
    'pause presentation', 'hide the presentation', 'hide presentation temporarily', 'hide the slide',
    'freeze the screen', 'hold on presentation', 'blank screen', 'pause', 'प्रस्तुति रोकें', 'প্রেজেন্টেশন পজ',
  ])) {
    return { intent: 'PAUSE_PRESENTATION', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.89, entities: {}, targetSlide: null, topic: '' };
  }

  if (hasAnyPhrase(cmd, ['mute microphone', 'mute the microphone', 'mute mic', 'mute the mic', 'turn off microphone', 'turn off the microphone', 'mute voice'])) {
    return { intent: 'MUTE_MIC', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['unmute microphone', 'unmute the microphone', 'unmute mic', 'unmute the mic', 'turn on microphone', 'turn on the microphone', 'unmute voice'])) {
    return { intent: 'UNMUTE_MIC', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['open settings', 'show settings', 'go to settings', 'open preferences', 'show preferences'])) {
    return { intent: 'OPEN_SETTINGS', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['show presentation controls', 'show the presentation controls', 'open presentation controls', 'show presenter controls', 'open presenter console', 'show controls'])) {
    return { intent: 'SHOW_CONTROLS', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.9, entities: {}, targetSlide: null, topic: '' };
  }

  // Presenter Tools
  if (hasAnyPhrase(cmd, ['laser pointer', 'activate laser', 'activate the laser', 'enable laser', 'turn on laser', 'turn on the laser', 'use laser', 'laser on', 'laser off'])) {
    return { intent: 'TOGGLE_LASER', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }
  if (
    hasAnyPhrase(cmd, ['clear annotations', 'clear all annotations', 'erase annotations', 'clear drawings', 'clear all drawings', 'wipe slide', 'erase drawings', 'erase the drawing', 'erase drawing']) ||
    /\b(?:clear|erase|wipe|remove|delete)\b.*\b(?:annotations?|drawings?|sketches?|highlights?|ink|marks?)\b/i.test(cmd)
  ) {
    return { intent: 'CLEAR_ANNOTATIONS', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }
  if (
    hasAnyPhrase(cmd, ['pen', 'highlighter', 'highlight', 'stroke', 'brush', 'line']) &&
    hasAnyPhrase(cmd, ['thicker', 'wider', 'bolder', 'heavier', 'thinner', 'narrower', 'finer', 'lighter', 'thickness'])
  ) {
    const isThinner = hasAnyPhrase(cmd, ['thinner', 'narrower', 'finer', 'lighter', 'decrease', 'reduce', 'smaller', 'less']);
    const tool = hasAnyPhrase(cmd, ['highlighter', 'highlight']) ? 'highlighter' : hasAnyPhrase(cmd, ['pen']) ? 'freehand' : null;
    return {
      intent: 'SET_PEN_WIDTH',
      category: INTENT_CATEGORIES.PRESENTATION_CONTROL,
      confidence: 0.92,
      entities: { widthDelta: isThinner ? -2 : 2, tool },
      targetSlide: null,
      topic: '',
    };
  }
  if (hasAnyPhrase(cmd, ['activate eraser', 'activate the eraser', 'enable eraser', 'turn on eraser', 'use eraser', 'use the eraser', 'eraser mode', 'switch to eraser'])) {
    return { intent: 'ACTIVATE_ERASER', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (
    hasAnyPhrase(cmd, ['highlighter']) ||
    (hasAnyPhrase(cmd, ['highlight']) && hasAnyPhrase(cmd, ['activate', 'enable', 'turn on', 'use', 'start', 'this area', 'area', 'section', 'text', 'color', 'change', 'switch', 'mode']))
  ) {
    const colorObj = extractColorEntity(cmd);
    return {
      intent: 'ACTIVATE_HIGHLIGHTER',
      category: INTENT_CATEGORIES.PRESENTATION_CONTROL,
      confidence: 0.92,
      entities: {
        ...(colorObj ? { color: colorObj.hex, colorName: colorObj.name } : {}),
      },
      targetSlide: null,
      topic: '',
    };
  }
  {
    const colorObj = extractColorEntity(cmd);
    const mentionsPen = hasAnyPhrase(cmd, ['digital pen', 'drawing pen', 'activate pen', 'activate the pen', 'enable pen', 'enable the pen', 'turn on pen', 'turn on the pen', 'start drawing', 'draw on slide']) ||
      (/\bpen\b/i.test(cmd) && (Boolean(colorObj) || hasAnyPhrase(cmd, ['activate', 'use', 'switch', 'change', 'select', 'enable', 'turn on', 'draw'])));
    if (mentionsPen) {
      return {
        intent: 'TOGGLE_PEN',
        category: INTENT_CATEGORIES.PRESENTATION_CONTROL,
        confidence: 0.93,
        entities: {
          ...(colorObj ? { color: colorObj.hex, colorName: colorObj.name } : {}),
        },
        targetSlide: null,
        topic: '',
      };
    }
  }
  if (hasAnyPhrase(cmd, ['spotlight', 'activate spotlight', 'activate the spotlight', 'enable spotlight', 'turn on spotlight', 'spotlight mode'])) {
    return { intent: 'TOGGLE_SPOTLIGHT', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['repeat last command', 'do that again', 'repeat that']) || cmd === 'again') {
    return { intent: 'REPEAT_LAST', category: INTENT_CATEGORIES.PRESENTATION_CONTROL, confidence: 0.9, entities: {}, targetSlide: null, topic: '' };
  }

  // --- Navigation ---
  const offset = extractRelativeOffset(cmd);
  if (offset !== null) {
    return {
      intent: offset > 0 ? 'NAV_OFFSET' : 'NAV_OFFSET',
      category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
      confidence: 0.94,
      entities: { delta: offset },
      targetSlide: null,
      topic: '',
    };
  }

  // Pan
  if (hasAnyPhrase(cmd, ['pan', 'move', 'shift', 'look', 'show', 'see', 'go', 'scroll', 'view']) &&
      hasAnyPhrase(cmd, ['left', 'right', 'upper', 'lower', 'up', 'down']) &&
      !hasAnyPhrase(cmd, ['slide', 'back', 'forward', 'next', 'previous'])) {
    const panX = hasAnyPhrase(cmd, ['left']) ? -1 : hasAnyPhrase(cmd, ['right']) ? 1 : 0;
    const panY = hasAnyPhrase(cmd, ['up', 'upper']) ? -1 : hasAnyPhrase(cmd, ['down', 'lower']) ? 1 : 0;
    return {
      intent: 'PAN_VIEW',
      category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
      confidence: 0.87,
      entities: { panX, panY },
      targetSlide: null,
      topic: '',
    };
  }

  // Focus image/diagram
  const imageWords = hasAnyPhrase(cmd, ['image', 'picture', 'photo', 'graphic', 'illustration', 'visual', 'diagram', 'chart']);
  const zoomWords = hasAnyPhrase(cmd, ['zoom', 'magnify', 'enlarge', 'bigger', 'larger', 'closer', 'shrink', 'smaller', 'focus']);
  const targetNum = extractTargetSlide(cmd);
  if (imageWords && (zoomWords || hasAnyPhrase(cmd, ['focus', 'show']))) {
    return {
      intent: 'FOCUS_IMAGE',
      category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
      confidence: 0.89,
      entities: { targetSlide: targetNum },
      targetSlide: targetNum,
      topic: '',
    };
  }

  const hasSlideRef = hasAnyPhrase(cmd, ['slide', 'page', 'presentation', 'deck', 'स्लाइड', 'স্লাইড']);
  if (hasAnyPhrase(cmd, ['first slide', 'beginning', 'start over', 'from the start', 'first page', 'pahla slide', 'pehla slide', 'prothom slide', 'প্রথম স্লাইড', 'पहली स्लाइड']) && (hasSlideRef || hasAnyPhrase(cmd, ['start over', 'from the start', 'beginning']))) {
    return { intent: 'FIRST_SLIDE', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.94, entities: { targetSlide: 1 }, targetSlide: 1, topic: '' };
  }
  if (hasAnyPhrase(cmd, ['last slide', 'final slide', 'end slide', 'aakhiri slide', 'akhiri slide', 'shesh slide', 'শেষ স্লাইড', 'आखिरी स्लाइड']) && !hasAnyPhrase(cmd, ['where i was', 'where i left off', 'i visited', 'show the last slide again'])) {
    return { intent: 'LAST_SLIDE', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.93, entities: { targetSlide: 'last' }, targetSlide: 'last', topic: '' };
  }

  if (targetNum !== null) {
    return {
      intent: 'GO_TO_SLIDE',
      category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
      confidence: 0.95,
      entities: { targetSlide: targetNum },
      targetSlide: targetNum,
      topic: '',
    };
  }

  // Semantic topic slide search ("Take me to the conclusion", "Find the slide about machine learning", "Open architecture slide")
  const navToTopicPhrases = [
    /\b(?:find|locate|search|open|show|display|jump\s+to|go\s+to|take\s+me\s+to|switch\s+to|bring\s+up|head\s+to|navigate\s+to)\s+(?:the\s+)?(?:slide|page|section)?\s*(?:about|on|for|with)?\s*(.+)$/i,
  ];
  const isNavDirectionOnly = hasAnyPhrase(cmd, [
    'next slide', 'previous slide', 'next one', 'previous one', 'move forward', 'go forward',
    'take me back', 'go back', 'move back', 'last slide again', 'previous topic', 'next topic',
    'what comes after', 'after this', 'what comes next',
  ]);
  if (!isNavDirectionOnly) {
    const topic = extractTopicQuery(cmd);
    if (topic && hasAnyPhrase(cmd, ['find', 'open', 'show', 'take me to', 'jump to', 'go to', 'switch to', 'bring up', 'search', 'locate', 'slide', 'conclusion', 'architecture', 'introduction'])) {
      const wantsInfoSearch = hasAnyPhrase(cmd, ['information', 'info', 'where is', 'mentions', 'details about', 'what does deck say']);
      return {
        intent: wantsInfoSearch ? 'FIND_INFORMATION' : 'FIND_SLIDE',
        category: wantsInfoSearch ? INTENT_CATEGORIES.PRESENTATION_INFORMATION : INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
        confidence: 0.87,
        entities: { topic, prompt: text },
        targetSlide: null,
        topic,
      };
    }
  }

  // Zoom controls
  if (hasAnyPhrase(cmd, ['reset zoom', 'reset the zoom', 'zoom reset', 'normal size', 'normal view', 'back to normal', 'original size', 'default zoom', 'fit to screen', '100 percent zoom'])) {
    return { intent: 'ZOOM_RESET', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (
    hasAnyPhrase(cmd, [
      'zoom out', 'zoom out the page', 'decrease zoom', 'decrease the zoom', 'reduce zoom', 'reduce the zoom',
      'shrink presentation', 'shrink the presentation', 'shrink slide', 'shrink the slide',
      'make everything smaller', 'make page smaller', 'make the page smaller',
      'make presentation smaller', 'make the presentation smaller', 'make slide smaller', 'make the slide smaller',
      'make it smaller', 'make this smaller',
    ]) ||
    (zoomWords && hasAnyPhrase(cmd, ['out', 'smaller', 'away', 'reduce', 'decrease', 'shrink']))
  ) {
    return { intent: 'ZOOM_OUT', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }
  if (
    hasAnyPhrase(cmd, [
      'zoom in', 'zoom in the page', 'increase zoom', 'increase the zoom',
      'enlarge presentation', 'enlarge the presentation', 'enlarge slide', 'enlarge the slide', 'enlarge the page',
      'magnify slide', 'magnify the slide', 'magnify the page',
      'make the page bigger', 'make page bigger', 'make the presentation bigger', 'make presentation bigger',
      'make everything bigger', 'make slide bigger', 'make the slide bigger', 'make it bigger', 'make it larger',
    ]) ||
    (zoomWords && hasAnyPhrase(cmd, ['in', 'closer', 'bigger', 'larger', 'increase', 'more', 'enlarge', 'magnify']))
  ) {
    return { intent: 'ZOOM_IN', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }

  // History back
  if (hasAnyPhrase(cmd, ['where i was', 'where i left off', 'last page i was on', 'last slide i was on', 'return to where i was']) || cmd === 'go back') {
    return { intent: 'HISTORY_BACK', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.9, entities: {}, targetSlide: null, topic: '' };
  }

  // Next slide paraphrases + Hindi/Bengali/Hinglish/Banglish
  if (
    hasAnyPhrase(cmd, [
      'next slide', 'move to next', 'move to the next', 'show me the next', 'show next slide',
      'let us move forward', 'lets move forward', 'move forward', 'go forward', 'advance forward',
      'step forward', 'move ahead', 'go ahead',
      'proceed to the next topic', 'proceed to next', 'next topic', 'what comes after this', 'what comes next',
      'next one', 'advance slide', 'skip forward', 'slide forward',
      'अगला', 'अगली स्लाइड', 'आगे चलो', 'आगे बढ़ो', 'नेक्स्ट स्लाइड',
      'agla', 'agla slide', 'aage badho', 'aage jao', 'next dikhao',
      'পরের', 'পরবর্তী', 'পরের স্লাইড', 'সামনে যাও',
      'porer', 'porer slide', 'poroborti', 'samne jao', 'next e jao',
    ]) ||
    cmd === 'next' || cmd === 'forward'
  ) {
    return { intent: 'NEXT_SLIDE', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.93, entities: {}, targetSlide: null, topic: '' };
  }

  // Previous slide paraphrases + Hindi/Bengali/Hinglish/Banglish
  if (
    hasAnyPhrase(cmd, [
      'previous slide', 'return to the previous', 'return to previous', 'go to previous', 'move back',
      'take me back', 'step back', 'step backward', 'move backward', 'go backward',
      'show the last slide again', 'show previous', 'last slide again',
      'revisit the previous topic', 'previous topic', 'previous one', 'back one slide',
      'पिछला', 'पिछली स्लाइड', 'पीछे जाओ', 'वापस जाओ',
      'pichla', 'pichli slide', 'peeche jao', 'piche jao', 'wapas jao',
      'আগের', 'পূর্ববর্তী', 'আগের স্লাইড', 'পিছনে যাও', 'আগে ফিরে যাও',
      'ager', 'ager slide', 'pichone jao', 'phire jao',
    ]) ||
    cmd === 'previous' || cmd === 'back'
  ) {
    return { intent: 'PREVIOUS_SLIDE', category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION, confidence: 0.92, entities: {}, targetSlide: null, topic: '' };
  }

  // Follow-up & Conversational questions (for chat / voice Q&A)
  const isFollowUp = hasAnyPhrase(cmd, [
    'explain more', 'tell me more', 'elaborate', 'what are its limitations', 'limitations',
    'disadvantages', 'advantages', 'benefits', 'why is it important', 'how does it work',
    'continue explaining', 'and what about', 'iska matlab', 'aur batao', 'iske fayde', 'iske nuksan',
    'aro bolo', 'etar mane', 'কেন', 'সীমাবদ্ধতা', 'সুবিধা', 'অসুবিধা', 'सीमाएं', 'फायदे',
  ]);
  if (isFollowUp || /\b(?:it|its|this|that)\b/i.test(cmd) && norm.isQuestion) {
    return {
      intent: 'FOLLOW_UP_QUESTION',
      category: INTENT_CATEGORIES.CONVERSATION,
      confidence: 0.84,
      entities: { prompt: text },
      targetSlide: null,
      topic: '',
    };
  }

  if (norm.isQuestion || hasAnyPhrase(cmd, ['explain', 'summarize', 'describe', 'what', 'why', 'how', 'tell me', 'samjhao', 'batao', 'bujhao', 'সমঝাও', 'বোঝাও', 'বলো', 'समझाओ', 'बताओ'])) {
    const topic = extractTopicQuery(cmd);
    const hasPresentationScope = hasDeck || hasSlideRef || hasAnyPhrase(cmd, ['slide', 'deck', 'presentation']);
    return {
      intent: topic && hasPresentationScope ? 'EXPLAIN_TOPIC' : 'GENERAL_QUESTION',
      category: topic && hasPresentationScope ? INTENT_CATEGORIES.PRESENTATION_INFORMATION : INTENT_CATEGORIES.CONVERSATION,
      confidence: 0.78,
      entities: { prompt: text, topic },
      targetSlide: null,
      topic,
    };
  }

  // Unrecognized freeform speech (e.g. presenter talking to audience)
  return {
    intent: 'UNKNOWN',
    category: INTENT_CATEGORIES.CONVERSATION,
    confidence: tokens.length <= 2 ? 0.35 : 0.2,
    entities: { prompt: text },
    targetSlide: null,
    topic: '',
  };
}

function splitCompoundClauses(effectiveRaw) {
  // First check implicit "Explain/Summarize the next/previous slide" without conjunction
  const implicitNext = effectiveRaw.match(/^(explain|summarize|describe|simplify)\s+(?:the\s+)?next\s+slide(.*)$/i);
  if (implicitNext) {
    return ['next slide', `${implicitNext[1]} this slide ${implicitNext[2] || ''}`.trim()];
  }
  const implicitPrev = effectiveRaw.match(/^(explain|summarize|describe|simplify)\s+(?:the\s+)?previous\s+slide(.*)$/i);
  if (implicitPrev) {
    return ['previous slide', `${implicitPrev[1]} this slide ${implicitPrev[2] || ''}`.trim()];
  }
  const implicitSlideNum = effectiveRaw.match(/^(explain|summarize|describe|simplify)\s+(?:the\s+)?slide\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)(.*)$/i);
  if (implicitSlideNum) {
    return [`go to slide ${implicitSlideNum[2]}`, `${implicitSlideNum[1]} this slide ${implicitSlideNum[3] || ''}`.trim()];
  }
  const hindiNextExplain = effectiveRaw.match(/(अगला|agla|পরের|porer)\s*(?:स्लाइड|স্লাইড|slide)?\s*(?:को|টা|ta)?\s*(समझाओ|samjhao|বোঝাও|বুঝিয়ে দাও|bujhao)/i);
  if (hindiNextExplain) {
    return ['next slide', 'explain this slide'];
  }

  // Split explicit conjunctions only when both halves look like clauses
  const parts = effectiveRaw
    .split(/\s+(?:and\s+then|and|then|aur\s+phir|aur|phir|ar|tarpor|और\s+फिर|और|फिर|তারপর|এবং|আর)\s+/i)
    .map(p => p.trim())
    .filter(Boolean);

  if (parts.length <= 1) return [effectiveRaw];
  // Only treat as compound if first part resolves to a clear action/nav intent
  return parts;
}

/**
 * Classifies a natural-language voice or chat utterance into a structured NLU result
 * with multi-step support, entity extraction, language metadata, and confidence score.
 */
export function classifyIntent(rawInput, context = {}) {
  const norm = normalizeUtterance(rawInput, context.preferredLanguage || 'en-IN');
  const langCode = norm.language?.code || 'en-IN';

  if (!norm.effectiveRaw) {
    return {
      intent: 'UNKNOWN',
      category: INTENT_CATEGORIES.CONVERSATION,
      entities: {},
      targetSlide: null,
      topic: '',
      language: norm.language,
      confidence: 0,
      needsClarification: false,
      clarificationQuestion: '',
      actions: [],
      requiredAction: null,
      negated: false,
      corrected: norm.corrected,
      normalizedText: '',
      source: 'local-nlu',
    };
  }

  if (norm.negated) {
    return {
      intent: 'NEGATED_COMMAND',
      category: INTENT_CATEGORIES.CONVERSATION,
      entities: {},
      targetSlide: null,
      topic: '',
      language: norm.language,
      confidence: 0.92,
      needsClarification: false,
      clarificationQuestion: '',
      actions: [],
      requiredAction: null,
      negated: true,
      corrected: norm.corrected,
      normalizedText: norm.commandText,
      source: 'local-nlu',
    };
  }

  const clauses = splitCompoundClauses(norm.normalized || norm.effectiveRaw);
  const clauseResults = clauses.map(c => classifyClause(c, norm, context));

  // If compound split produced multiple meaningful intents
  const actionableClauses = clauseResults.filter(r => r.intent !== 'UNKNOWN' && r.intent !== 'GENERAL_QUESTION');
  if (clauses.length > 1 && actionableClauses.length >= 2) {
    const actions = actionableClauses
      .map(r => {
        const mapped = mapActionObject(r.intent, r.entities, langCode);
        return mapped ? { ...mapped, intent: r.intent, target: r.targetSlide } : null;
      })
      .filter(Boolean);
    const minConfidence = Math.min(...actionableClauses.map(r => r.confidence));
    const lastTopic = [...actionableClauses].reverse().find(r => r.topic)?.topic || '';
    const firstTarget = actionableClauses.find(r => r.targetSlide !== null)?.targetSlide ?? null;

    return {
      intent: 'MULTI_STEP_ACTION',
      category: INTENT_CATEGORIES.PRESENTATION_NAVIGATION,
      entities: {
        subIntents: actionableClauses.map(r => r.intent),
        targetSlide: firstTarget,
        topic: lastTopic,
        prompt: norm.effectiveRaw,
      },
      targetSlide: firstTarget,
      topic: lastTopic,
      language: norm.language,
      confidence: Number(minConfidence.toFixed(2)),
      needsClarification: false,
      clarificationQuestion: '',
      actions,
      requiredAction: actions[0] || null,
      negated: false,
      corrected: norm.corrected,
      normalizedText: norm.commandText,
      source: 'local-nlu',
    };
  }

  // Single-clause classification (whole utterance fallback if split hurt context)
  const single = clauseResults.length === 1
    ? clauseResults[0]
    : classifyClause(norm.effectiveRaw, norm, context);

  // Special handling: "Go back and explain the diagram" where first part was navigation and second was info
  const actionObj = mapActionObject(single.intent, { ...single.entities, prompt: single.entities.prompt || norm.effectiveRaw }, langCode);
  const actions = actionObj ? [{ ...actionObj, intent: single.intent, target: single.targetSlide }] : [];

  return {
    intent: single.intent,
    category: single.category || categoryForIntent(single.intent),
    entities: single.entities || {},
    targetSlide: single.targetSlide ?? null,
    topic: single.topic || '',
    language: norm.language,
    confidence: Number((single.confidence || 0).toFixed(2)),
    needsClarification: Boolean(single.needsClarification),
    clarificationQuestion: single.clarificationQuestion || '',
    actions,
    requiredAction: actions[0] || null,
    negated: false,
    corrected: norm.corrected,
    normalizedText: norm.commandText,
    source: 'local-nlu',
  };
}
