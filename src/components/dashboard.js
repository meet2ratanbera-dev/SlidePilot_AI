import { escapeHtml, formatBytes, formatDurationHuman, formatRelativeDate } from '../utils/helpers.js';

export function renderDashboardView(container, {
  user,
  presentations = [],
  analyticsSummary = null,
  onNavigate,
  onUploadClick,
  onSelectPresentation,
  onPresentImmediately,
  onOpenAiForDeck,
}) {
  const recent = presentations.slice(0, 4);
  const totalSessions = analyticsSummary?.totalSessions ?? 0;
  const totalDuration = analyticsSummary?.totalDurationSeconds ?? 0;
  const voiceSuccessRate = analyticsSummary?.voiceTotal > 0
    ? `${Math.round((analyticsSummary.voiceSuccess / analyticsSummary.voiceTotal) * 100)}%`
    : '—';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <span class="badge badge-accent">YOUR WORKSPACE</span>
        <h2 style="margin-top:8px;">Welcome back, ${escapeHtml(user?.name || 'Presenter')}</h2>
        <p>Manage decks, rehearse with AI speaker notes, and present hands-free on any projector.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn" type="button" id="dashUploadBtn">+ Upload Presentation</button>
        <button class="btn btn-primary" type="button" id="dashStartNewBtn">▶ Start New Presentation</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <small>Presentations</small>
        <strong>${presentations.length}</strong>
        <span>Stored in Supabase</span>
      </div>
      <div class="stat-card">
        <small>Sessions Presented</small>
        <strong>${totalSessions}</strong>
        <span>Recorded live runs</span>
      </div>
      <div class="stat-card">
        <small>Total Speaking Time</small>
        <strong>${formatDurationHuman(totalDuration)}</strong>
        <span>Tracked across sessions</span>
      </div>
      <div class="stat-card">
        <small>Voice Accuracy</small>
        <strong>${voiceSuccessRate}</strong>
        <span>${analyticsSummary?.voiceTotal ? `${analyticsSummary.voiceSuccess}/${analyticsSummary.voiceTotal} commands` : 'No voice commands yet'}</span>
      </div>
    </div>

    <div class="action-grid">
      <button class="action-card accent-blue" type="button" id="cardUploadAction">
        <span class="action-icon">⇧</span>
        <strong>Upload Presentation</strong>
        <small>Import PPTX or PDF with instant slide text &amp; thumbnail indexing.</small>
      </button>
      <button class="action-card accent-purple" type="button" id="cardLibraryAction">
        <span class="action-icon">▶</span>
        <strong>My Presentations</strong>
        <small>Organize categories, favourites, speaker notes &amp; launch Presenter View.</small>
      </button>
      <button class="action-card accent-teal" type="button" id="cardAiAction">
        <span class="action-icon">✦</span>
        <strong>AI Presentation Copilot</strong>
        <small>Explain slides, decode diagrams &amp; generate audience Q&amp;A.</small>
      </button>
    </div>

    <div class="dashboard-split">
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:16px;">Recent Presentations</h3>
            <small style="color:var(--muted);">Jump back into your latest decks</small>
          </div>
          <button class="btn btn-sm" type="button" id="dashViewAllBtn">View all</button>
        </div>
        ${recent.length ? `
          <div class="presentation-list">
            ${recent.map(deck => `
              <div class="deck-row" data-id="${escapeHtml(deck.id)}">
                <span class="deck-type-badge ${deck.fileType === 'pdf' ? 'pdf' : ''}">${escapeHtml((deck.fileType || 'pptx').toUpperCase())}</span>
                <div class="deck-info">
                  <strong>${escapeHtml(deck.name)}</strong>
                  <div class="deck-meta">
                    <span>${escapeHtml(deck.category || 'General')}</span>
                    <span>•</span>
                    <span>${formatBytes(deck.fileSize)}</span>
                    <span>•</span>
                    <span>${formatRelativeDate(deck.lastOpened)}</span>
                  </div>
                </div>
                <div class="deck-actions">
                  <button class="btn btn-sm" type="button" data-ai-deck="${escapeHtml(deck.id)}" title="Open in AI Copilot">✦ AI</button>
                  <button class="btn btn-primary btn-sm" type="button" data-present-deck="${escapeHtml(deck.id)}">Present</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty-block">
            <strong>No presentations imported yet</strong>
            <span>Upload a PowerPoint (.pptx) or PDF to unlock Presenter View and AI Copilot.</span>
            <button class="btn btn-primary btn-sm" type="button" id="emptyUploadTrigger">Import first presentation</button>
          </div>
        `}
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:16px;">AI Copilot Quick Access</h3>
            <small style="color:var(--muted);">Select a deck and run instant slide intelligence</small>
          </div>
          <span class="badge badge-accent">Gemini Ready</span>
        </div>
        <div style="display:grid;gap:10px;">
          <div class="setting-row" style="padding:12px 14px;">
            <div>
              <strong>Summarize &amp; Explain Slides</strong>
              <small>Extract key points, explain complex diagrams, and craft clear transitions.</small>
            </div>
            <button class="btn btn-sm" type="button" data-quick-nav="aiPage">Open Chat</button>
          </div>
          <div class="setting-row" style="padding:12px 14px;">
            <div>
              <strong>Multilingual Voice Navigation</strong>
              <small>Supports EN-IN, EN-US, Hindi &amp; Bengali with spoken confirmation.</small>
            </div>
            <button class="btn btn-sm" type="button" data-quick-nav="voicePage">Configure</button>
          </div>
          <div class="setting-row" style="padding:12px 14px;">
            <div>
              <strong>Real-Time Presenter Tools</strong>
              <small>Laser pointer, digital pen annotations, spotlight mode &amp; live timers.</small>
            </div>
            <button class="btn btn-sm" type="button" data-quick-nav="presentationsPage">Launch Deck</button>
          </div>
        </div>
      </section>
    </div>
  `;

  container.querySelector('#dashUploadBtn').addEventListener('click', onUploadClick);
  container.querySelector('#dashStartNewBtn').addEventListener('click', () => {
    if (recent[0]) onPresentImmediately(recent[0].id);
    else onUploadClick();
  });
  container.querySelector('#cardUploadAction').addEventListener('click', onUploadClick);
  container.querySelector('#cardLibraryAction').addEventListener('click', () => onNavigate('presentationsPage'));
  container.querySelector('#cardAiAction').addEventListener('click', () => onNavigate('aiPage'));
  container.querySelector('#dashViewAllBtn').addEventListener('click', () => onNavigate('recentPage'));
  container.querySelector('#emptyUploadTrigger')?.addEventListener('click', onUploadClick);

  container.querySelectorAll('[data-quick-nav]').forEach(btn => {
    btn.addEventListener('click', () => onNavigate(btn.dataset.quickNav));
  });
  container.querySelectorAll('[data-present-deck]').forEach(btn => {
    btn.addEventListener('click', () => onPresentImmediately(btn.dataset.presentDeck));
  });
  container.querySelectorAll('[data-ai-deck]').forEach(btn => {
    btn.addEventListener('click', () => onOpenAiForDeck(btn.dataset.aiDeck));
  });
  container.querySelectorAll('.deck-row .deck-info').forEach(el => {
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => onSelectPresentation(el.closest('.deck-row').dataset.id));
  });
}
