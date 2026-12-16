import { KEYBOARD_SHORTCUTS } from '../utils/constants.js';
import { escapeHtml } from '../utils/helpers.js';

const HELP_CATEGORIES = [
  {
    title: 'Getting Started & Local/Cloud Storage',
    items: [
      { q: 'Does SlidePilot AI work without cloud credentials?', a: 'Yes. Local Mode stores accounts (PBKDF2), presentations, speaker notes, AI chat history, analytics, and rehearsals locally in IndexedDB and works completely offline.' },
      { q: 'How does optional Cloud Mode work?', a: 'When VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured, you can enable Cloud Mode in Settings to sync decks, notes, preferences, analytics, and rehearsals to Supabase with Row Level Security (RLS).' },
      { q: 'Are my files modified when I draw annotations?', a: 'No. Digital pen strokes, laser pointer, and spotlight overlays render non-destructively on top of the slide.' },
    ],
  },
  {
    title: 'Presenter View, Rehearsal & Remote',
    items: [
      { q: 'How do I use Presentation Rehearsal Mode?', a: 'Open Presentation Rehearsal from the sidebar, pick a deck, and speak or type your explanation. SlidePilot tracks speaking time per slide and compares your transcript against key concepts from your slides.' },
      { q: 'Do audiences see my speaker notes or AI chat?', a: 'Never. Speaker notes, AI chat, bookmarks, timers, and the next-slide preview remain private inside your Presenter Console.' },
      { q: 'How do I pair a smartphone remote?', a: 'While presenting, click 📱 Remote in the Presenter Console to generate a 6-digit pairing code and open /remote.html on your phone.' },
    ],
  },
  {
    title: 'Free AI Copilot & Voice Control',
    items: [
      { q: 'Which AI providers are supported for free?', a: 'SlidePilot prioritizes Ollama (100% free local inference), followed by Google Gemini free tier, Groq free developer tier, OpenRouter (:free models only), and a local extractive fallback when offline.' },
      { q: 'Which languages does voice control support?', a: 'English (India), English (US), Hindi (hi-IN), and Bengali (bn-IN), with optional SpeechSynthesis spoken confirmations.' },
      { q: 'Why does Wake Word use a prefix gate in browser mode?', a: 'Standard browser SpeechRecognition is not a low-power always-on wake engine. SlidePilot supports a modular wake-word hook plus manual listening fallback.' },
    ],
  },
];

export function renderHelpCenterView(container, { searchQuery = '' } = {}) {
  const query = searchQuery.trim().toLowerCase();

  const filteredCategories = HELP_CATEGORIES.map(cat => ({
    ...cat,
    items: cat.items.filter(item =>
      !query || `${cat.title} ${item.q} ${item.a}`.toLowerCase().includes(query)
    ),
  })).filter(cat => cat.items.length > 0);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Help Center &amp; Keyboard Shortcuts</h2>
        <p>Guides, free-first AI setup, local/cloud privacy, and keyboard shortcuts.</p>
      </div>
      <input class="input" id="helpSearchInput" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search help topics…" style="max-width:280px;" aria-label="Search help topics" />
    </div>

    <section class="card" style="margin-bottom:20px;">
      <h3 style="margin:0 0 12px;font-size:16px;">Keyboard Shortcuts</h3>
      <div style="overflow:auto;">
        <table class="shortcut-table">
          <thead>
            <tr><th>Shortcut</th><th>Action</th><th>Where</th></tr>
          </thead>
          <tbody>
            ${KEYBOARD_SHORTCUTS.map(s => `
              <tr>
                <td><kbd>${escapeHtml(s.key)}</kbd></td>
                <td>${escapeHtml(s.action)}</td>
                <td style="color:var(--muted);">${escapeHtml(s.scope)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <div class="help-grid">
      ${filteredCategories.length ? filteredCategories.map(cat => `
        <section class="card">
          <h3 style="margin:0 0 10px;font-size:15px;">${escapeHtml(cat.title)}</h3>
          ${cat.items.map(item => `
            <details class="help-faq">
              <summary>${escapeHtml(item.q)}</summary>
              <p>${escapeHtml(item.a)}</p>
            </details>
          `).join('')}
        </section>
      `).join('') : `
        <div class="empty-block" style="grid-column:1/-1;">
          <strong>No help articles match “${escapeHtml(searchQuery)}”</strong>
        </div>
      `}
    </div>
  `;

  const input = container.querySelector('#helpSearchInput');
  input.addEventListener('input', e => {
    const val = e.target.value;
    renderHelpCenterView(container, { searchQuery: val });
    const nextInput = container.querySelector('#helpSearchInput');
    nextInput.focus();
    nextInput.setSelectionRange(val.length, val.length);
  });
}
