const onesAndTeens = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8,
  nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13, fourteen: 14, fourteenth: 14, fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16, seventeen: 17, seventeenth: 17, eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19,
};

const tensMap = {
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
  forty: 40, fortieth: 40,
  fifty: 50, fiftieth: 50,
  sixty: 60, sixtieth: 60,
  seventy: 70, seventieth: 70,
  eighty: 80, eightieth: 80,
  ninety: 90, ninetieth: 90,
};

const tensPattern = '(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';
const onesPattern = '(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)';
const numberExpression = `(\\d+|${tensPattern}[- ]${onesPattern}|[a-z]+)`;

export function parseSpokenNumber(value) {
  if (!value) return null;
  const word = String(value).toLowerCase().replace(/-/g, ' ').trim();
  const numeric = Number(word);
  if (Number.isInteger(numeric) && numeric > 0) return numeric;
  if (onesAndTeens[word]) return onesAndTeens[word];
  if (tensMap[word]) return tensMap[word];

  const compound = word.match(new RegExp(`^(${tensPattern})\\s+(${onesPattern})$`));
  if (compound) {
    return tensMap[compound[1]] + onesAndTeens[compound[2]];
  }
  return null;
}

function includesAny(text, words) {
  return words.some(word => {
    if (/[^\x00-\x7F]/.test(word)) return text.includes(word);
    return new RegExp(`\\b${word}\\b`).test(text);
  });
}

function readSlideTarget(text) {
  const patterns = [
    new RegExp(`\\b(?:slide|page)\\s+(?:number\\s+)?${numberExpression}\\b`),
    new RegExp(`\\b(?:the )?${numberExpression}\\s+(?:slide|page|one)\\b`),
    new RegExp(`\\b(?:to|at|on|number)\\s+(?:the )?${numberExpression}(?:\\s+(?:slide|page|one))?\\b`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = [...match].slice(1).find(part => part && parseSpokenNumber(part));
      if (value) return parseSpokenNumber(value);
    }
  }
  return null;
}

/**
 * Local fast intent parser for presentation commands (supports navigation,
 * multi-step offsets, zoom/pan/focus, slide search, lifecycle, AI triggers,
 * plus common Hindi/Bengali navigation phrases).
 */
export function interpretPresentationCommand(transcript, { isPaused = false } = {}) {
  const text = String(transcript || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(?:please|could you|can you|would you|for me|thanks|hey slidepilot|slidepilot)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return null;

  // 1. Presentation start / end / pause / resume
  if (includesAny(text, ['end presentation', 'stop presentation', 'close presentation', 'finish presentation'])) {
    return { action: { type: 'SLIDEPILOT_END_PRESENT' }, label: 'End presentation', spoken: 'Ending presentation.' };
  }
  if (includesAny(text, ['start presentation', 'begin presentation', 'start presenting'])) {
    return { action: { type: 'SLIDEPILOT_START_PRESENT' }, label: 'Start presentation', spoken: 'Starting presentation.' };
  }
  if (includesAny(text, ['resume', 'unpause', 'continue', 'carry on', 'keep going', 'bring back', 'show again', 'show the slides again']) && isPaused) {
    return { action: { type: 'SLIDEPILOT_PAUSE', paused: false }, label: 'Resume presentation', spoken: 'Resuming presentation.' };
  }
  if (includesAny(text, ['pause', 'black screen', 'blank screen', 'hide the slide', 'hold on', 'freeze the screen', 'pause presentation'])) {
    return { action: { type: 'SLIDEPILOT_PAUSE', paused: true }, label: 'Pause presentation', spoken: 'Pausing presentation.' };
  }
  if (includesAny(text, ['resume presentation', 'unpause presentation'])) {
    return { action: { type: 'SLIDEPILOT_PAUSE', paused: false }, label: 'Resume presentation', spoken: 'Resuming presentation.' };
  }

  // 2. AI Copilot Voice Commands
  if (includesAny(text, ['explain this slide', 'explain current slide', 'explain slide', 'explain the slide'])) {
    return {
      action: { type: 'SLIDEPILOT_AI_COMMAND', mode: 'explain', prompt: 'Explain the current slide in simple language.' },
      label: 'AI: Explain this slide',
      spoken: 'Asking SlidePilot AI to explain this slide.',
    };
  }
  if (includesAny(text, ['summarize this slide', 'summarize slide', 'summary of this slide', 'summarise this slide'])) {
    return {
      action: { type: 'SLIDEPILOT_AI_COMMAND', mode: 'summarize', prompt: 'Summarize the current slide concisely.' },
      label: 'AI: Summarize slide',
      spoken: 'Summarizing this slide.',
    };
  }
  if (includesAny(text, ['what is this diagram', 'explain this diagram', 'explain the diagram', 'explain diagram', 'explain chart'])) {
    return {
      action: { type: 'SLIDEPILOT_AI_COMMAND', mode: 'diagram', prompt: 'Explain the diagram, chart, or visual on this slide.' },
      label: 'AI: Explain diagram',
      spoken: 'Analyzing the visual on this slide.',
    };
  }
  if (includesAny(text, ['what should i explain next', 'how should i explain', 'suggest explanation', 'what next'])) {
    return {
      action: { type: 'SLIDEPILOT_AI_COMMAND', mode: 'delivery', prompt: 'Suggest how I should explain this slide and transition next.' },
      label: 'AI: Suggest explanation',
      spoken: 'Generating speaking suggestions.',
    };
  }
  if (includesAny(text, ['generate speaker notes', 'create speaker notes', 'write speaker notes'])) {
    return {
      action: { type: 'SLIDEPILOT_GENERATE_NOTES' },
      label: 'AI: Generate speaker notes',
      spoken: 'Generating speaker notes for this slide.',
    };
  }
  const askAiMatch = text.match(/\b(?:ask ai|ask slidepilot)\s+(?:about\s+)?(.+)$/);
  if (askAiMatch?.[1]) {
    return {
      action: { type: 'SLIDEPILOT_AI_COMMAND', mode: 'chat', prompt: askAiMatch[1].trim() },
      label: `AI: ${askAiMatch[1].trim()}`,
      spoken: 'Asking SlidePilot AI.',
    };
  }

  // 2b. Annotation & Presenter Tool Voice Commands
  if (includesAny(text, ['activate laser pointer', 'enable laser pointer', 'laser pointer', 'turn on laser'])) {
    return { action: { type: 'SLIDEPILOT_TOGGLE_LASER' }, label: 'Toggle laser pointer', spoken: 'Toggling laser pointer.' };
  }
  if (includesAny(text, ['activate digital pen', 'enable digital pen', 'digital pen', 'drawing pen'])) {
    return { action: { type: 'SLIDEPILOT_TOGGLE_PEN' }, label: 'Toggle digital pen', spoken: 'Toggling digital pen.' };
  }
  if (includesAny(text, ['clear annotations', 'erase annotations', 'clear drawings', 'wipe slide'])) {
    return { action: { type: 'SLIDEPILOT_CLEAR_ANNOTATIONS' }, label: 'Clear annotations', spoken: 'Clearing annotations.' };
  }
  if (includesAny(text, ['activate spotlight', 'enable spotlight', 'spotlight mode', 'turn on spotlight'])) {
    return { action: { type: 'SLIDEPILOT_TOGGLE_SPOTLIGHT' }, label: 'Toggle spotlight', spoken: 'Toggling spotlight.' };
  }

  // 3. Multi-slide relative navigation ("move back two slides", "go forward 3 slides")
  const multiStepMatch = text.match(new RegExp(`\\b(?:move|go|step|jump|skip)\\s+(back|backward|previous|forward|ahead|next)\\s+${numberExpression}\\s+(?:slides?|pages?)\\b`));
  if (multiStepMatch) {
    const count = parseSpokenNumber(multiStepMatch[2]);
    if (count) {
      const backward = ['back', 'backward', 'previous'].includes(multiStepMatch[1]);
      const delta = backward ? -count : count;
      return {
        action: { type: 'SLIDEPILOT_NAV', delta },
        label: `${backward ? 'Back' : 'Forward'} ${count} slides`,
        spoken: `Moving ${backward ? 'back' : 'forward'} ${count} slides.`,
      };
    }
  }

  // 4. Pan controls
  const panIntent = includesAny(text, ['pan', 'move', 'shift', 'look', 'show', 'see', 'go', 'scroll', 'view']);
  if (panIntent && includesAny(text, ['left', 'right', 'upper', 'up', 'lower', 'down'])) {
    const x = includesAny(text, ['left']) ? -1 : includesAny(text, ['right']) ? 1 : 0;
    const y = includesAny(text, ['up', 'upper']) ? -1 : includesAny(text, ['down', 'lower']) ? 1 : 0;
    const dirLabel = x < 0 ? 'left' : x > 0 ? 'right' : y < 0 ? 'up' : 'down';
    return { action: { type: 'SLIDEPILOT_PAN', x, y }, label: `Pan view ${dirLabel}`, spoken: `Moving view ${dirLabel}.` };
  }

  // 5. Focus on diagram / image
  const imageIntent = includesAny(text, ['image', 'picture', 'photo', 'graphic', 'illustration', 'visual', 'diagram', 'chart']);
  const zoomIntent = includesAny(text, ['zoom', 'magnify', 'magnification', 'enlarge', 'bigger', 'larger', 'closer', 'shrink', 'smaller', 'focus']);
  const slideTarget = readSlideTarget(text);
  const imagePageMatch = text.match(new RegExp(`\\b(?:on|at|from)\\s+(?:slide|page)\\s+${numberExpression}\\b`));
  if (imageIntent && (zoomIntent || includesAny(text, ['focus', 'show']))) {
    const imagePage = imagePageMatch ? [...imagePageMatch].slice(1).find(part => parseSpokenNumber(part)) : null;
    const page = imagePage ? parseSpokenNumber(imagePage) : slideTarget;
    return {
      action: { type: 'SLIDEPILOT_FOCUS_IMAGE', page },
      label: page ? `Focus diagram on slide ${page}` : 'Focus diagram on this slide',
      spoken: 'Focusing on the diagram.',
    };
  }

  // 6. First / Last / Go to Slide #
  const goToVerb = includesAny(text, ['go', 'take', 'jump', 'show', 'open', 'switch', 'move', 'display', 'bring', 'see', 'head', 'return', 'start']);
  const directionWords = includesAny(text, ['next', 'forward', 'advance', 'ahead', 'following', 'back', 'backward', 'previous', 'prior', 'earlier']);
  const hasSlideContext = includesAny(text, ['slide', 'page', 'presentation', 'deck']);

  if (includesAny(text, ['first', 'beginning', 'start over', 'from the start']) && hasSlideContext) {
    return { action: { type: 'SLIDEPILOT_GOTO', page: 1 }, label: 'Go to first slide', spoken: 'Moving to slide one.' };
  }
  if (includesAny(text, ['last', 'final', 'end']) && hasSlideContext && !includesAny(text, ['where i was', 'where i left off', 'i visited', 'i was on'])) {
    return { action: { type: 'SLIDEPILOT_GOTO', page: 'last' }, label: 'Go to last slide', spoken: 'Moving to the last slide.' };
  }
  if (slideTarget && (goToVerb || /\b(?:slide|page)\s+\d+\b/.test(text)) && (!directionWords || /\bto\b.*\b(?:slide|page)\b/.test(text))) {
    return { action: { type: 'SLIDEPILOT_GOTO', page: slideTarget }, label: `Go to slide ${slideTarget}`, spoken: `Moving to slide ${slideTarget}.` };
  }

  // 7. Semantic/Topic slide search ("find slide about machine learning", "open architecture slide", "show conclusion")
  const aboutMatch = text.match(/\b(?:find|open|show|display|jump to|go to|search)\s+(?:the\s+)?(?:slide|page)\s+(?:about|on|for|with)\s+(.+)$/);
  if (aboutMatch?.[1]) {
    const query = aboutMatch[1].replace(/\b(?:the|a|an|please)\b/g, '').trim();
    if (query) {
      return { action: { type: 'SLIDEPILOT_FIND_SLIDE', query }, label: `Find “${query}”`, spoken: `Searching for ${query}.` };
    }
  }

  const titleRequest = text.match(/\b(?:open|show|display|find|jump to|switch to|go to|take me to|bring up|navigate to)\s+(?:(?:me|the)\s+)?(.+?)\s+(?:slide|page)\b/);
  if (titleRequest?.[1]) {
    const query = titleRequest[1].replace(/\b(?:the|a|an|please)\b/g, '').trim();
    if (query && !parseSpokenNumber(query)) {
      return { action: { type: 'SLIDEPILOT_FIND_SLIDE', query }, label: `Find “${query}” slide`, spoken: `Opening ${query} slide.` };
    }
  }

  const directTopicFind = text.match(/\b(?:find|open|show)\s+(?:the\s+)?(.+)$/);
  if (directTopicFind?.[1] && !includesAny(directTopicFind[1], ['next', 'previous', 'back', 'zoom', 'left', 'right', 'up', 'down'])) {
    const query = directTopicFind[1].replace(/\b(?:the|a|an|please|slide|page)\b/g, '').trim();
    if (query.length >= 3 && !parseSpokenNumber(query)) {
      return { action: { type: 'SLIDEPILOT_FIND_SLIDE', query }, label: `Find “${query}”`, spoken: `Finding ${query}.` };
    }
  }

  // 8. Zoom controls
  if (includesAny(text, ['reset', 'restore', 'normal size', 'normal view', 'back to normal', 'return to normal', 'original size', 'original view', 'fit', 'default zoom', 'zoom reset'])) {
    return { action: { type: 'SLIDEPILOT_ZOOM_RESET' }, label: 'Reset zoom', spoken: 'Resetting zoom.' };
  }
  if (zoomIntent && includesAny(text, ['out', 'back', 'smaller', 'away', 'reduce', 'decrease', 'shrink'])) {
    return { action: { type: 'SLIDEPILOT_ZOOM', value: 0.8 }, label: 'Zoom out', spoken: 'Zooming out.' };
  }
  if (zoomIntent && includesAny(text, ['in', 'closer', 'bigger', 'larger', 'increase', 'up', 'more'])) {
    return { action: { type: 'SLIDEPILOT_ZOOM', value: 1.25 }, label: 'Zoom in', spoken: 'Zooming in.' };
  }

  // 9. Repeat & History Back
  if (includesAny(text, ['again', 'repeat that', 'do that again', 'repeat last command'])) {
    return { action: { type: 'SLIDEPILOT_REPEAT_LAST' }, label: 'Repeat last command', spoken: 'Repeating last command.' };
  }
  if (includesAny(text, ['go back', 'back', 'where i was', 'where i left off', 'last page i was on', 'last slide i was on'])) {
    return { action: { type: 'SLIDEPILOT_HISTORY_BACK' }, label: 'Return to last visited slide', spoken: 'Returning to previous slide.' };
  }

  // 10. Next / Previous (including Hindi & Bengali cues)
  if (includesAny(text, ['next', 'forward', 'advance', 'ahead', 'following', 'move on', 'skip', 'another', 'agla', 'aage', 'अगला', 'आगे', 'পরের', 'পরবর্তী', 'সামনে'])) {
    return { action: { type: 'SLIDEPILOT_NAV', delta: 1 }, label: 'Next slide', spoken: 'Next slide.' };
  }
  if (includesAny(text, ['previous', 'prior', 'backward', 'earlier', 'preceding', 'last one', 'pichla', 'peeche', 'पिछला', 'पीछे', 'আগের', 'পূর্ববর্তী', 'পিছনে'])) {
    return { action: { type: 'SLIDEPILOT_NAV', delta: -1 }, label: 'Previous slide', spoken: 'Previous slide.' };
  }

  if (slideTarget && goToVerb && !directionWords) {
    return { action: { type: 'SLIDEPILOT_GOTO', page: slideTarget }, label: `Go to slide ${slideTarget}`, spoken: `Moving to slide ${slideTarget}.` };
  }
  return null;
}
