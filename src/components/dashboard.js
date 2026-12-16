import { escapeHtml, formatBytes, formatDurationHuman, formatRelativeDate } from '../utils/helpers.js';
import { renderLucideIcon } from '../utils/icons.js';

export function renderDashboardView(container, {
  user,
  presentations = [],
  sessions = [],
  rehearsals = [],
  analyticsSummary = null,
  aiStatus = { configured: false, activeProvider: 'ollama' },
  onNavigate,
  onUploadClick,
  onSelectPresentation,
  onPresentImmediately,
  onOpenAiForDeck,
}) {
  const recent = presentations.slice(0, 4);
  const totalSessions = analyticsSummary?.totalSessions ?? 0;
  const totalRehearsals = analyticsSummary?.rehearsalSessions ?? rehearsals.length ?? 0;
  const totalDuration = analyticsSummary?.totalDurationSeconds ?? 0;
  const voiceSuccessRate = analyticsSummary?.voiceTotal > 0
    ? `${Math.round((analyticsSummary.voiceSuccess / analyticsSummary.voiceTotal) * 100)}%`
    : '—';

  const recentActivity = [
    ...sessions.slice(0, 3).map(s => ({
      kind: 'Live Session',
      title: s.presentationName,
      detail: `${s.slidesCovered}/${s.totalSlides} slides · ${formatDurationHuman(s.durationSeconds)}`,
      at: s.endedAt || s.startedAt,
    })),
    ...rehearsals.slice(0, 3).map(r => ({
      kind: 'Rehearsal',
      title: r.presentationName,
      detail: `${r.slidesPractised}/${r.totalSlides} slides · ${formatDurationHuman(r.durationSeconds)}`,
      at: r.endedAt || r.startedAt,
    })),
  ]
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 4);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <span class="badge badge-accent">SLIDEPILOT AI v3.0 WORKSPACE</span>
        <h2 style="margin-top:8px;">Welcome back, ${escapeHtml(user?.name || 'Presenter')}</h2>
        <p>Present hands-free, practise in Rehearsal Mode, and query slides with free local or cloud AI.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn" type="button" id="dashUploadBtn">${renderLucideIcon('upload', { size: 15 })} Upload Presentation</button>
        <button class="btn btn-primary" type="button" id="dashStartNewBtn">${renderLucideIcon('play', { size: 15 })} Start Presentation</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <small>Presentations</small>
        <strong>${presentations.length}</strong>
        <span>Total decks in library</span>
      </div>
      <div class="stat-card">
        <small>Sessions &amp; Rehearsals</small>
        <strong>${totalSessions + totalRehearsals}</strong>
        <span>${totalSessions} live · ${totalRehearsals} practice</span>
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
        <span class="action-icon">${renderLucideIcon('upload', { size: 20 })}</span>
        <strong>Upload Presentation</strong>
        <small>Import PPTX or PDF with instant slide text &amp; thumbnail indexing.</small>
      </button>
      <button class="action-card accent-purple" type="button" id="cardRehearsalAction">
        <span class="action-icon">${renderLucideIcon('rehearsal', { size: 20 })}</span>
        <strong>Presentation Rehearsal</strong>
        <small>Practise slide-by-slide with speech transcript &amp; concept coverage checks.</small>
      </button>
      <button class="action-card accent-teal" type="button" id="cardAiAction">
        <span class="action-icon">${renderLucideIcon('ai', { size: 20 })}</span>
        <strong>AI Presentation Copilot</strong>
        <small>Explain slides, decode diagrams &amp; generate viva/audience Q&amp;A.</small>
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
            <span>Upload a PowerPoint (.pptx) or PDF to unlock Presenter View, Rehearsal Mode, and AI Copilot.</span>
            <button class="btn btn-primary btn-sm" type="button" id="emptyUploadTrigger">Import first presentation</button>
          </div>
        `}
      </section>

      <div style="display:grid;gap:16px;align-content:start;">
        <section class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div>
              <h3 style="margin:0;font-size:16px;">AI Copilot &amp; Quick Actions</h3>
              <small style="color:var(--muted);">Free-first provider fallback (Ollama → Gemini → Groq → OpenRouter)</small>
            </div>
            <span class="badge ${aiStatus.configured ? 'badge-success' : 'badge-accent'}">
              ${aiStatus.configured ? escapeHtml(aiStatus.activeProvider) : 'Local Fallback'}
            </span>
          </div>
          <div style="display:grid;gap:8px;">
            <div class="setting-row" style="padding:10px 12px;">
              <div>
                <strong>AI Slide Chat &amp; Q&amp;A</strong>
                <small>BM25 slide retrieval, simple-English explanations &amp; viva prep.</small>
              </div>
              <button class="btn btn-sm" type="button" data-quick-nav="aiPage">Open Chat</button>
            </div>
            <div class="setting-row" style="padding:10px 12px;">
              <div>
                <strong>Multilingual Voice Navigation</strong>
                <small>EN-IN, EN-US, Hindi &amp; Bengali with spoken confirmation.</small>
              </div>
              <button class="btn btn-sm" type="button" data-quick-nav="voicePage">Configure</button>
            </div>
          </div>
        </section>

        <section class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div>
              <h3 style="margin:0;font-size:16px;">Recent Activity</h3>
              <small style="color:var(--muted);">Recorded presentations &amp; rehearsals</small>
            </div>
            <button class="btn btn-sm" type="button" data-quick-nav="analyticsPage">Analytics</button>
          </div>
          ${recentActivity.length ? `
            <div style="display:grid;gap:8px;">
              ${recentActivity.map(item => `
                <div class="deck-row" style="padding:9px 12px;">
                  <span class="badge ${item.kind === 'Rehearsal' ? 'badge-accent' : 'badge-success'}">${escapeHtml(item.kind)}</span>
                  <div class="deck-info">
                    <strong>${escapeHtml(item.title)}</strong>
                    <div class="deck-meta"><span>${escapeHtml(item.detail)}</span><span>•</span><span>${formatRelativeDate(item.at)}</span></div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <div class="empty-block" style="padding:18px;">
              <strong>No recorded activity yet</strong>
              <span>Present or rehearse a deck to see real session metrics here.</span>
            </div>
          `}
        </section>
      </div>
    </div>
  `;

  container.querySelector('#dashUploadBtn').addEventListener('click', onUploadClick);
  container.querySelector('#dashStartNewBtn').addEventListener('click', () => {
    if (recent[0]) onPresentImmediately(recent[0].id);
    else onUploadClick();
  });
  container.querySelector('#cardUploadAction').addEventListener('click', onUploadClick);
  container.querySelector('#cardRehearsalAction').addEventListener('click', () => onNavigate('rehearsalPage'));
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
  container.querySelectorAll('.deck-row[data-id] .deck-info').forEach(el => {
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => onSelectPresentation(el.closest('.deck-row').dataset.id));
  });
}
