const COPILOT_MODE_INSTRUCTIONS = {
  chat: 'Answer the presenter question clearly and directly.',
  explain: 'Explain the current slide in clear, natural language for an audience.',
  summarize: 'Summarize the current slide in 2-3 concise sentences.',
  diagram: 'Explain the diagram, architecture, chart, or visual workflow associated with this slide.',
  keypoints: 'Extract the most important takeaways from the current slide as crisp bullet points.',
  deck_summary: 'Summarize the entire presentation arc, key themes, and main conclusions.',
  find: 'Locate the most relevant slide(s) and concepts matching the presenter query and explain where they appear.',
  simple_english: 'Explain difficult technical concepts on this slide in plain, beginner-friendly English with a simple analogy.',
  questions: 'Generate 5 realistic viva / audience questions based on the presentation content.',
  answers: 'Provide concise, accurate answers to likely audience/viva questions strictly grounded in the presentation.',
  related: 'Suggest 3-5 relevant related concepts or examples connected to this slide.',
  delivery: 'Suggest how the presenter should explain this slide and smoothly transition to the next one.',
};

const NOTE_STYLE_INSTRUCTIONS = {
  short: 'Create concise speaking notes (60-90 words) with bullet cues: opening line, 2-3 core points, and transition.',
  detailed: 'Create comprehensive speaker notes (140-200 words) covering opening hook, detailed talking points, key definitions, and transition.',
  simple: 'Create beginner-friendly speaker notes in plain, jargon-free language with one everyday analogy.',
  technical: 'Create technically rigorous speaker notes highlighting architecture, trade-offs, formulas/mechanisms, and edge cases.',
  examples: 'Create practical real-world examples and concrete scenarios the presenter can share while explaining this slide.',
  questions: 'List 3-4 likely audience/viva questions for this slide with brief suggested answers.',
  transitions: 'Write 3 smooth transition options to bridge from the current slide into the next slide.',
};

function resolveLanguageDirective(languageCode = '') {
  const code = String(languageCode || '').toLowerCase();
  if (code === 'hi') {
    return 'Respond naturally in Hindi (Devanagari) while keeping specialized technical English terms accurate.';
  }
  if (code === 'hinglish') {
    return 'Respond naturally in Hinglish (Hindi-English mix) while keeping technical English terminology clear and accurate.';
  }
  if (code === 'bn') {
    return 'Respond naturally in Bengali while keeping specialized technical English terms accurate.';
  }
  if (code === 'bn-en' || code === 'banglish') {
    return 'Respond naturally in Bengali-English mixed phrasing while keeping technical English terminology intact.';
  }
  return 'Respond in natural, clear English matching the presenter query.';
}

export function buildCopilotSystemInstruction(context = {}, { style = 'balanced', visionAttached = false, responseLanguage = '' } = {}) {
  const styleHint =
    style === 'concise'
      ? 'Keep responses brief and scannable (under 140 words where possible).'
      : style === 'detailed'
        ? 'Provide thorough explanations with clear structure and helpful context.'
        : 'Keep answers clear, balanced, and ready for a speaker to glance at quickly.';
  const langRule = resolveLanguageDirective(responseLanguage || context.responseLanguage);

  return [
    'You are SlidePilot AI, an intelligent conversational presentation copilot assisting a live presenter.',
    `Active presentation: "${context.presentationName || 'Untitled'}" (${context.totalSlides || 0} slides).`,
    `Current slide: #${context.currentSlide || 1} — "${context.currentSlideTitle || 'Untitled'}".`,
    visionAttached
      ? 'A visual snapshot of the current slide is attached. Describe only visual elements clearly visible in the snapshot and slide text.'
      : 'NO visual image was supplied for this request — only extracted slide text and notes are available. Never claim to have seen a diagram or chart image if only text was supplied.',
    '',
    'Strict grounding rules:',
    '1. Base presentation-specific answers strictly on the supplied slide excerpts and speaker notes.',
    '2. Clearly separate facts directly found in the presentation (label "**From your slides:**") from supplementary explanations or presenter tips (label "**Presenter insight:**").',
    '3. If requested information is not present in the provided slides, state that clearly rather than inventing slide content.',
    `4. ${styleHint}`,
    `5. ${langRule}`,
  ].join('\n');
}

export function buildCopilotPrompt({ message, mode = 'chat', context = {}, history = [] }) {
  const slideBlocks = (context.relevantSlides || []).map(slide => {
    const parts = [`[Slide ${slide.slideNumber}] Title: ${slide.title || 'Untitled'}`];
    if (slide.text) parts.push(`Text: ${slide.text}`);
    if (slide.notes) parts.push(`Speaker notes: ${slide.notes}`);
    return parts.join('\n');
  });

  const currentSlideNote = context.currentSlideNotes
    ? `Current slide speaker notes:\n${context.currentSlideNotes}`
    : 'Current slide speaker notes: (none)';

  const recentHistory = history
    .slice(-6)
    .map(msg => `${msg.role === 'assistant' ? 'SlidePilot AI' : 'Presenter'}: ${msg.content}`)
    .join('\n');

  const modeDirective = COPILOT_MODE_INSTRUCTIONS[mode] || COPILOT_MODE_INSTRUCTIONS.chat;

  return [
    `Task mode: ${mode} (${modeDirective})`,
    `Current slide #${context.currentSlide || 1} of ${context.totalSlides || 1}`,
    currentSlideNote,
    '',
    'Retrieved presentation context:',
    slideBlocks.length ? slideBlocks.join('\n\n---\n\n') : '(No slide text extracted for this deck yet.)',
    recentHistory ? `\nRecent conversation:\n${recentHistory}` : '',
    `\nPresenter request:\n${message}`,
  ].filter(Boolean).join('\n');
}

export async function generateSpeakerNotes(provider, { presentationName, slide, nextSlide, style = 'short' }) {
  const styleInstruction = NOTE_STYLE_INSTRUCTIONS[style] || NOTE_STYLE_INSTRUCTIONS.short;
  const systemInstruction = `You are SlidePilot AI creating private presenter speaker notes. ${styleInstruction}`;
  const prompt = [
    `Presentation: ${presentationName || 'Untitled'}`,
    `Style: ${style}`,
    `Slide #${slide?.slideNumber || 1}: ${slide?.title || 'Untitled'}`,
    `Slide text:\n${slide?.text || '(Visual or minimal text slide)'}`,
    nextSlide ? `Next slide (#${nextSlide.slideNumber}): ${nextSlide.title || 'Untitled'}` : 'This is the final slide.',
    '',
    'Format cleanly as actionable presenter bullets.',
  ].join('\n');

  return provider.generateText({ prompt, systemInstruction });
}

export async function classifyVoiceIntent(
  provider,
  { transcript, currentSlide, totalSlides, isPaused, language = '', recentContext = [] }
) {
  const systemInstruction = [
    'Classify a natural-language presentation voice or chat utterance (English, Hindi, Bengali, Hinglish, or Banglish) into strict JSON only (no markdown fences).',
    'Allowed action types:',
    '- {"type":"SLIDEPILOT_NAV","delta":number,"intent":"NEXT_SLIDE"|"PREVIOUS_SLIDE"|"NAV_OFFSET","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_GOTO","page":number|"last","intent":"GO_TO_SLIDE"|"FIRST_SLIDE"|"LAST_SLIDE","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_FIND_SLIDE","query":string,"intent":"FIND_SLIDE","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_ZOOM","value":number,"intent":"ZOOM_IN"|"ZOOM_OUT","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_ZOOM_RESET","intent":"ZOOM_RESET","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_FOCUS_IMAGE","page":number|null,"intent":"FOCUS_IMAGE","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_PAUSE","paused":boolean,"intent":"PAUSE_PRESENTATION"|"RESUME_PRESENTATION","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_SCREEN_MODE","mode":"black"|"white"|"normal","intent":"BLACK_SCREEN"|"WHITE_SCREEN"|"NORMAL_SCREEN","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_TOGGLE_LASER"|"SLIDEPILOT_TOGGLE_PEN"|"SLIDEPILOT_TOGGLE_SPOTLIGHT"|"SLIDEPILOT_CLEAR_ANNOTATIONS"|"SLIDEPILOT_GENERATE_NOTES","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_END_PRESENT","intent":"END_PRESENTATION","confidence":number,"label":string}',
    '- {"type":"SLIDEPILOT_AI_COMMAND","mode":"explain"|"summarize"|"diagram"|"deck_summary"|"simple_english"|"questions"|"keypoints"|"related"|"delivery"|"chat","prompt":string,"intent":string,"confidence":number,"label":string}',
    '- {"type":"UNKNOWN","confidence":0,"label":"Unrecognized command"}',
  ].join('\n');

  const recentSnippet = Array.isArray(recentContext) && recentContext.length
    ? `\nRecent context: ${recentContext.map(m => `${m.role}: ${String(m.content || '').slice(0, 100)}`).join(' | ')}`
    : '';
  const prompt = `Utterance: "${transcript}"\nLanguage hint: ${language || 'auto'}\nCurrent slide: ${currentSlide || 1}/${totalSlides || 1}\nPaused: ${Boolean(isPaused)}${recentSnippet}\nReturn JSON:`;
  const raw = await provider.generateText({ prompt, systemInstruction });
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed?.type || parsed.type === 'UNKNOWN') return null;
    const { label, intent, confidence, ...action } = parsed;
    return {
      action,
      intent: intent || action.type,
      confidence: typeof confidence === 'number' ? confidence : 0.82,
      label: label || 'AI natural command',
    };
  } catch {
    return null;
  }
}

export async function generateAnalyticsRecommendations(provider, report) {
  const systemInstruction =
    'You are a presentation coach. Provide 3 concise, specific, actionable coaching recommendations strictly based on the provided measured session metrics. Never invent numbers or claim to measure pronunciation, emotion, or vocal confidence.';
  const prompt = `Session metrics:\n${JSON.stringify(report, null, 2)}\n\nProvide 3 bullet-point recommendations:`;
  return provider.generateText({ prompt, systemInstruction });
}

export async function generateRehearsalFeedback(provider, report) {
  const systemInstruction = [
    'You are a presentation rehearsal coach.',
    'Give 3-4 practical, grounded suggestions to help the presenter cover missing slide concepts and improve pacing.',
    'STRICT RULE: Never claim to measure pronunciation, voice quality, facial expression, confidence, or emotions. Base feedback strictly on the transcript text, covered/missing slide concepts, and slide durations provided.',
  ].join(' ');
  const prompt = `Rehearsal data:\n${JSON.stringify(report, null, 2)}\n\nProvide concise bullet-point improvement suggestions:`;
  return provider.generateText({ prompt, systemInstruction });
}
