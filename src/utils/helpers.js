export function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHuman(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins < 60) return secs ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function formatRelativeDate(isoString) {
  if (!isoString) return 'Just now';
  const time = new Date(isoString).getTime();
  if (!Number.isFinite(time)) return 'Recently';
  const diffSec = Math.floor((Date.now() - time) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function debounce(fn, delay = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function stripFileExtension(filename) {
  return String(filename || 'Untitled').replace(/\.[^.]+$/, '');
}

export function getFileExtension(filename) {
  const parts = String(filename || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

export function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
  const clean = String(hex || '').match(/.{2}/g) || [];
  return new Uint8Array(clean.map(byte => Number.parseInt(byte, 16)));
}

/**
 * Lightweight, XSS-safe markdown-to-HTML renderer for AI responses.
 */
export function renderSafeMarkdown(markdown) {
  const raw = String(markdown || '');
  const escaped = escapeHtml(raw);
  const blocks = escaped.split(/```([\s\S]*?)```/g);
  return blocks.map((segment, index) => {
    if (index % 2 === 1) {
      const lines = segment.replace(/^\w*\n/, '');
      return `<pre class="ai-code"><code>${lines}</code></pre>`;
    }
    const lines = segment.split(/\r?\n/);
    const htmlLines = [];
    let inList = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        continue;
      }
      const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/) || trimmed.match(/^\d+\.\s+(.*)$/);
      if (bulletMatch) {
        if (!inList) { htmlLines.push('<ul>'); inList = true; }
        htmlLines.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
        continue;
      }
      if (inList) { htmlLines.push('</ul>'); inList = false; }
      const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
      if (headingMatch) {
        const level = Math.min(4, headingMatch[1].length + 2);
        htmlLines.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
      } else {
        htmlLines.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
      }
    }
    if (inList) htmlLines.push('</ul>');
    return htmlLines.join('');
  }).join('');
}

function formatInlineMarkdown(text) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/**
 * Chunk & score slides locally using BM25-inspired term overlap so large decks
 * only send relevant slides to the AI API.
 */
export function retrieveRelevantSlides(slides, query, currentSlideNumber = 1, maxSlides = 6) {
  if (!Array.isArray(slides) || !slides.length) return [];
  const tokens = normalizeTokens(query);
  const scored = slides.map((slide, idx) => {
    const slideNum = slide.slideNumber ?? idx + 1;
    const titleTokens = normalizeTokens(slide.title || '');
    const bodyTokens = normalizeTokens(`${slide.text || ''} ${slide.notes || ''}`);
    let score = 0;

    if (slideNum === currentSlideNumber) score += 2.5;
    if (Math.abs(slideNum - currentSlideNumber) === 1) score += 0.6;

    for (const token of tokens) {
      if (titleTokens.includes(token)) score += 3.0;
      const occurrences = bodyTokens.filter(t => t === token || (token.length > 3 && t.startsWith(token))).length;
      if (occurrences > 0) score += 1.2 + Math.min(2, occurrences * 0.35);
    }

    return { slide, score, slideNum };
  });

  scored.sort((a, b) => b.score - a.score || a.slideNum - b.slideNum);
  const picked = scored.slice(0, maxSlides).map(item => item.slide);
  return picked.sort((a, b) => (a.slideNumber ?? 0) - (b.slideNumber ?? 0));
}

function normalizeTokens(text) {
  const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'about', 'this', 'that', 'what', 'which', 'slide', 'slides', 'explain', 'summarize', 'please']);
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(token => token.length > 1 && !stopWords.has(token));
}
