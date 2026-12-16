import { retrieveRelevantSlides } from '../utils/helpers.js';

/**
 * Deterministic, honest local extractive fallback when no AI provider
 * (Ollama, Gemini, Groq, OpenRouter) is configured or reachable.
 * Never fabricates LLM output or pretends to visually inspect images.
 */
export function buildLocalExtractiveReply({ message = '', mode = 'chat', context = {} }) {
  const slides = context.relevantSlides || [];
  const currentNum = context.currentSlide || 1;
  const currentTitle = context.currentSlideTitle || `Slide ${currentNum}`;
  const notes = context.currentSlideNotes || '';
  const currentSlide = slides.find(s => s.slideNumber === currentNum) || slides[0];

  const header = `**Local Extractive Mode** *(No live AI model active — grounded directly in extracted slide text)*\n\n`;

  if (mode === 'diagram') {
    const text = currentSlide?.text?.trim();
    return (
      header +
      `**From your slides (Slide #${currentNum} — ${currentTitle}):**\n` +
      (text
        ? `${text.slice(0, 420)}\n\n`
        : 'No text was extracted for this slide.\n\n') +
      `**Note:** Visual diagram analysis requires a multimodal AI model (such as Gemini). Connect Ollama or an API provider in \`.env\` for full diagram interpretation.`
    );
  }

  if (mode === 'deck_summary') {
    const bullets = slides.slice(0, 8).map(s => `- **Slide ${s.slideNumber} (${s.title || 'Untitled'}):** ${(s.text || '').slice(0, 120) || 'Visual slide'}`);
    return (
      header +
      `**Presentation Outline (${context.presentationName || 'Deck'}):**\n` +
      (bullets.length ? bullets.join('\n') : '- No slide text extracted yet.')
    );
  }

  if (mode === 'questions' || mode === 'answers') {
    const focusTitle = currentSlide?.title || currentTitle;
    const snippet = (currentSlide?.text || notes || '').slice(0, 220);
    return (
      header +
      `**From your slides (Slide #${currentNum} — ${focusTitle}):**\n` +
      (snippet ? `${snippet}\n\n` : '') +
      `**Practice prompts:**\n- What problem or concept does "${focusTitle}" address?\n- How does this slide connect to the previous and next slides?`
    );
  }

  const matched = slides.length ? slides : retrieveRelevantSlides([], message, currentNum, 3);
  const excerpts = matched.slice(0, 3).map(s => {
    const body = (s.text || '').trim().slice(0, 240);
    return `- **Slide ${s.slideNumber} (${s.title || 'Untitled'}):** ${body || 'No extracted text.'}`;
  });

  return (
    header +
    `**From your slides:**\n${excerpts.length ? excerpts.join('\n') : 'No matching slide text found.'}` +
    (notes ? `\n\n**Speaker notes on Slide #${currentNum}:**\n${notes.slice(0, 260)}` : '')
  );
}

export function buildLocalSpeakerNotes({ slide = {}, nextSlide = null, style = 'short' }) {
  const title = slide.title || `Slide ${slide.slideNumber || 1}`;
  const sentences = String(slide.text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean);

  const lines = [
    `• Introduce "${title}".`,
    ...sentences.slice(0, style === 'detailed' ? 5 : 3).map(s => `• ${s.slice(0, 140)}`),
  ];
  if (nextSlide) {
    lines.push(`• Transition: Next we'll cover "${nextSlide.title || `Slide ${nextSlide.slideNumber}`}".`);
  }
  return lines.join('\n');
}
