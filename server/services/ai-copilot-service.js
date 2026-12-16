export function buildCopilotSystemInstruction(context = {}) {
  return [
    'You are SlidePilot AI, an intelligent presentation copilot assisting a live presenter.',
    `Active presentation: "${context.presentationName || 'Untitled'}" (${context.totalSlides || 0} slides).`,
    `Current slide: #${context.currentSlide || 1} — "${context.currentSlideTitle || 'Untitled'}".`,
    '',
    'Strict grounding rules:',
    '1. Base presentation-specific answers strictly on the supplied slide excerpts and speaker notes.',
    '2. Clearly separate facts directly found in the presentation (label "**From your slides:**") from supplementary explanations or presenter tips (label "**Presenter insight:**").',
    '3. If requested information is not present in the provided slides, state that clearly rather than inventing slide content.',
    '4. Keep answers clear, well-structured, and ready for a speaker to glance at quickly.',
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

  return [
    `Task mode: ${mode}`,
    `Current slide #${context.currentSlide || 1} of ${context.totalSlides || 1}`,
    currentSlideNote,
    '',
    'Retrieved presentation context:',
    slideBlocks.length ? slideBlocks.join('\n\n---\n\n') : '(No slide text extracted for this deck yet.)',
    recentHistory ? `\nRecent conversation:\n${recentHistory}` : '',
    `\nPresenter request:\n${message}`,
  ].filter(Boolean).join('\n');
}

export async function generateSpeakerNotes(provider, { presentationName, slide, nextSlide }) {
  const systemInstruction = 'You are SlidePilot AI creating concise, actionable presenter speaker notes. Return bullet points covering: opening hook, core concept explanation, everyday analogy/example if helpful, and a smooth transition to the next slide.';
  const prompt = [
    `Presentation: ${presentationName || 'Untitled'}`,
    `Slide #${slide?.slideNumber || 1}: ${slide?.title || 'Untitled'}`,
    `Slide text:\n${slide?.text || '(Visual or minimal text slide)'}`,
    nextSlide ? `Next slide (#${nextSlide.slideNumber}): ${nextSlide.title || 'Untitled'}` : 'This is the final slide.',
    '',
    'Write concise presenter notes (max 140 words) formatted as short bullet points.',
  ].join('\n');

  return provider.generateText({ prompt, systemInstruction });
}

export async function classifyVoiceIntent(provider, { transcript, currentSlide, totalSlides, isPaused }) {
  const systemInstruction = [
    'Classify a spoken presentation command into strict JSON only (no markdown fences).',
    'Allowed action types:',
    '- {"type":"SLIDEPILOT_NAV","delta":number,"label":string}',
    '- {"type":"SLIDEPILOT_GOTO","page":number|"last","label":string}',
    '- {"type":"SLIDEPILOT_FIND_SLIDE","query":string,"label":string}',
    '- {"type":"SLIDEPILOT_ZOOM","value":number,"label":string}',
    '- {"type":"SLIDEPILOT_ZOOM_RESET","label":string}',
    '- {"type":"SLIDEPILOT_FOCUS_IMAGE","page":number|null,"label":string}',
    '- {"type":"SLIDEPILOT_PAUSE","paused":boolean,"label":string}',
    '- {"type":"SLIDEPILOT_END_PRESENT","label":string}',
    '- {"type":"SLIDEPILOT_AI_COMMAND","mode":"explain"|"summarize"|"diagram"|"delivery"|"chat","prompt":string,"label":string}',
    '- {"type":"UNKNOWN","label":"Unrecognized command"}',
  ].join('\n');

  const prompt = `Transcript: "${transcript}"\nCurrent slide: ${currentSlide || 1}/${totalSlides || 1}\nPaused: ${Boolean(isPaused)}\nReturn JSON:`;
  const raw = await provider.generateText({ prompt, systemInstruction });
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed?.type || parsed.type === 'UNKNOWN') return null;
    const { label, ...action } = parsed;
    return { action, label: label || 'AI voice command' };
  } catch {
    return null;
  }
}

export async function generateAnalyticsRecommendations(provider, report) {
  const systemInstruction = 'You are a presentation coach. Provide 3 concise, specific, actionable coaching recommendations strictly based on the provided measured session metrics. Never invent numbers.';
  const prompt = `Session metrics:\n${JSON.stringify(report, null, 2)}\n\nProvide 3 bullet-point recommendations:`;
  return provider.generateText({ prompt, systemInstruction });
}
