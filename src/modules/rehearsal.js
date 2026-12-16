import { createId } from '../utils/helpers.js';
import { databaseService } from '../services/database-service.js';
import { storageService } from '../services/storage-service.js';
import { aiService } from '../services/ai-service.js';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'about', 'have',
  'will', 'been', 'were', 'what', 'when', 'where', 'which', 'while', 'their', 'there',
  'these', 'those', 'slide', 'page', 'also', 'more', 'some', 'such', 'than', 'then',
  'only', 'over', 'each', 'other', 'used', 'using', 'based', 'between', 'through',
]);

/**
 * Extracts significant key concepts from a slide's title, text, and notes.
 */
export function extractSlideConcepts(slide = {}, customNotes = '', limit = 8) {
  const source = `${slide.title || ''} ${slide.text || ''} ${customNotes || slide.notes || ''}`;
  const tokens = source
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const counts = new Map();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word]) => word);
}

/**
 * Compares a spoken/typed rehearsal transcript against expected slide concepts.
 */
export function evaluateSlideCoverage(concepts = [], transcript = '') {
  const cleanText = String(transcript || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ');
  const words = new Set(cleanText.split(/\s+/).filter(Boolean));

  const covered = [];
  const missing = [];
  for (const concept of concepts) {
    const stem = concept.slice(0, Math.max(4, concept.length - 2));
    const matched = words.has(concept) || Array.from(words).some(w => w.startsWith(stem));
    if (matched) covered.push(concept);
    else missing.push(concept);
  }

  const ratio = concepts.length ? Math.round((covered.length / concepts.length) * 100) : 100;
  return { covered, missing, coveragePercent: ratio };
}

export function buildLocalRehearsalSuggestions({ slideReports = [], missingConcepts = [], durationSeconds = 0 }) {
  const tips = [];
  if (missingConcepts.length) {
    tips.push(`• Address uncovered slide concepts: ${missingConcepts.slice(0, 6).join(', ')}.`);
  } else {
    tips.push('• You mentioned all extracted key terms across your practised slides.');
  }
  const shortSlides = slideReports.filter(s => s.durationSeconds < 10);
  if (shortSlides.length) {
    tips.push(`• Slides spent under 10s (${shortSlides.map(s => `#${s.slideNumber}`).join(', ')}): consider adding an example or transition cue.`);
  }
  const longSlides = slideReports.filter(s => s.durationSeconds > 120);
  if (longSlides.length) {
    tips.push(`• Slides over 2 minutes (${longSlides.map(s => `#${s.slideNumber}`).join(', ')}): consider splitting talking points for tighter pacing.`);
  }
  if (!tips.length) {
    tips.push(`• Practised ${slideReports.length} slide(s) in ${durationSeconds}s. Review transcripts below to refine your flow.`);
  }
  return tips.join('\n');
}

export function createRehearsalManager() {
  let active = null;
  let lastTickAt = 0;

  function flushTime(now = Date.now()) {
    if (!active || active.paused) {
      lastTickAt = now;
      return;
    }
    const deltaSec = Math.max(0, Math.round((now - lastTickAt) / 1000));
    const slideState = active.slides[active.currentSlide];
    if (slideState) {
      slideState.durationSeconds += deltaSec;
    }
    active.totalDurationSeconds += deltaSec;
    lastTickAt = now;
  }

  return {
    start({ ownerId, deckMeta, extractedDeck, customNotesMap = {} }) {
      if (!extractedDeck?.slides?.length) {
        throw new Error('Select a presentation with at least one slide to rehearse.');
      }
      const now = Date.now();
      const slides = {};
      for (const s of extractedDeck.slides) {
        const concepts = extractSlideConcepts(s, customNotesMap[s.slideNumber]);
        slides[s.slideNumber] = {
          slideNumber: s.slideNumber,
          title: s.title || `Slide ${s.slideNumber}`,
          concepts,
          transcript: '',
          durationSeconds: 0,
          visited: s.slideNumber === 1,
        };
      }

      active = {
        id: createId(),
        ownerId: ownerId || null,
        presentationId: deckMeta?.id || null,
        presentationName: deckMeta?.name || 'Untitled',
        totalSlides: extractedDeck.totalSlides || extractedDeck.slides.length,
        currentSlide: 1,
        paused: false,
        totalDurationSeconds: 0,
        startedAt: new Date(now).toISOString(),
        slides,
      };
      lastTickAt = now;
      return this.getSnapshot();
    },

    tick() {
      flushTime(Date.now());
      return this.getSnapshot();
    },

    setPaused(paused) {
      if (!active) return null;
      flushTime(Date.now());
      active.paused = Boolean(paused);
      lastTickAt = Date.now();
      return this.getSnapshot();
    },

    goToSlide(slideNumber) {
      if (!active) return null;
      flushTime(Date.now());
      const target = Math.max(1, Math.min(active.totalSlides, Number(slideNumber) || 1));
      active.currentSlide = target;
      if (active.slides[target]) active.slides[target].visited = true;
      return this.getSnapshot();
    },

    setSlideTranscript(slideNumber, transcript) {
      if (!active) return null;
      const target = active.slides[slideNumber || active.currentSlide];
      if (!target) return null;
      target.transcript = String(transcript || '');
      return this.getSnapshot();
    },

    appendTranscript(text) {
      if (!active || active.paused) return null;
      const target = active.slides[active.currentSlide];
      if (!target) return null;
      const addition = String(text || '').trim();
      if (!addition) return this.getSnapshot();
      target.transcript = target.transcript ? `${target.transcript} ${addition}` : addition;
      return this.getSnapshot();
    },

    getSnapshot() {
      if (!active) return null;
      const cur = active.slides[active.currentSlide];
      const coverage = evaluateSlideCoverage(cur?.concepts || [], cur?.transcript || '');
      return {
        ...active,
        currentSlideData: cur ? { ...cur, ...coverage } : null,
      };
    },

    async finish({ useAi = true } = {}) {
      if (!active) return null;
      flushTime(Date.now());

      const slideReports = Object.values(active.slides)
        .filter(s => s.visited || s.transcript.trim() || s.durationSeconds > 0)
        .map(s => {
          const cov = evaluateSlideCoverage(s.concepts, s.transcript);
          return {
            slideNumber: s.slideNumber,
            title: s.title,
            durationSeconds: s.durationSeconds,
            transcript: s.transcript,
            coveredConcepts: cov.covered,
            missingConcepts: cov.missing,
            coveragePercent: cov.coveragePercent,
          };
        });

      const coveredSet = new Set();
      const missingSet = new Set();
      for (const r of slideReports) {
        r.coveredConcepts.forEach(c => coveredSet.add(c));
        r.missingConcepts.forEach(c => missingSet.add(c));
      }
      for (const c of coveredSet) missingSet.delete(c);

      const durationSeconds = Math.max(1, active.totalDurationSeconds || 1);
      const coveredConcepts = Array.from(coveredSet);
      const missingConcepts = Array.from(missingSet);

      let aiSuggestions = null;
      if (useAi) {
        aiSuggestions = await aiService.generateRehearsalFeedback({
          presentationName: active.presentationName,
          durationSeconds,
          coveredConcepts,
          missingConcepts,
          slideReports,
          transcript: slideReports.map(r => `[Slide ${r.slideNumber}] ${r.transcript}`).join('\n'),
        });
      }
      if (!aiSuggestions) {
        aiSuggestions = buildLocalRehearsalSuggestions({ slideReports, missingConcepts, durationSeconds });
      }

      const completed = {
        id: active.id,
        ownerId: active.ownerId,
        presentationId: active.presentationId,
        presentationName: active.presentationName,
        totalSlides: active.totalSlides,
        slidesPractised: slideReports.length || 1,
        durationSeconds,
        averageSlideSeconds: slideReports.length
          ? Math.round(durationSeconds / slideReports.length)
          : durationSeconds,
        coveredConcepts,
        missingConcepts,
        slideReports,
        aiSuggestions,
        startedAt: active.startedAt,
        endedAt: new Date().toISOString(),
      };

      const ownerId = active.ownerId;
      active = null;
      if (ownerId) {
        await databaseService.saveRehearsalSession(completed, ownerId);
        storageService.syncRehearsalToCloud(completed).catch(() => {});
      }
      return completed;
    },

    cancel() {
      active = null;
    },
  };
}
