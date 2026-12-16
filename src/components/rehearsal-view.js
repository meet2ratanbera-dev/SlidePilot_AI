import { escapeHtml, formatDuration, formatDurationHuman, formatRelativeDate } from '../utils/helpers.js';

export function renderRehearsalView(container, {
  presentations = [],
  activeDeckMeta = null,
  extractedDeck = null,
  rehearsalSnapshot = null,
  micListening = false,
  micSupported = false,
  lastReport = null,
  pastRehearsals = [],
  onSelectDeck,
  onStart,
  onTogglePause,
  onStop,
  onChangeSlide,
  onToggleMic,
  onTranscriptChange,
  onDismissReport,
}) {
  const isRunning = Boolean(rehearsalSnapshot);
  const currentSlide = rehearsalSnapshot?.currentSlide || 1;
  const totalSlides = rehearsalSnapshot?.totalSlides || extractedDeck?.totalSlides || 1;
  const slideData = extractedDeck?.slides?.[currentSlide - 1] || null;
  const slideRehearsal = rehearsalSnapshot?.currentSlideData || null;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Presentation Rehearsal Mode</h2>
        <p>Practise slide-by-slide with live speech transcription, concept coverage checks, and optional AI coaching.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        ${!isRunning ? `
          <select class="select" id="rehDeckSelect" style="width:auto;min-width:210px;" aria-label="Select presentation to rehearse">
            ${presentations.length
              ? presentations.map(d => `<option value="${escapeHtml(d.id)}" ${d.id === activeDeckMeta?.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')
              : '<option value="">No presentations uploaded</option>'}
          </select>
          <button class="btn btn-primary" id="rehStartBtn" type="button" ${!extractedDeck ? 'disabled' : ''}>▶ Start Rehearsal</button>
        ` : `
          <span class="badge badge-accent" style="font-family:var(--font-mono);font-size:13px;">⏱ ${formatDuration(rehearsalSnapshot.totalDurationSeconds)}</span>
          <button class="btn" id="rehPauseBtn" type="button">${rehearsalSnapshot.paused ? '▶ Resume' : 'Ⅱ Pause'}</button>
          <button class="btn btn-danger" id="rehStopBtn" type="button">■ Finish &amp; Report</button>
        `}
      </div>
    </div>

    ${lastReport ? `
      <section class="card" style="margin-bottom:20px;border-color:var(--border-strong);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
          <div>
            <span class="badge badge-success">REHEARSAL REPORT</span>
            <h3 style="margin:6px 0 0;font-size:17px;">${escapeHtml(lastReport.presentationName)}</h3>
          </div>
          <button class="btn btn-sm" id="rehDismissReportBtn" type="button">Close Report</button>
        </div>

        <div class="stats-grid" style="margin-bottom:16px;">
          <div class="stat-card">
            <small>Total Practice Duration</small>
            <strong>${formatDurationHuman(lastReport.durationSeconds)}</strong>
          </div>
          <div class="stat-card">
            <small>Slides Practised</small>
            <strong>${lastReport.slidesPractised} / ${lastReport.totalSlides}</strong>
          </div>
          <div class="stat-card">
            <small>Avg Time / Slide</small>
            <strong>${formatDurationHuman(lastReport.averageSlideSeconds)}</strong>
          </div>
          <div class="stat-card">
            <small>Concepts Covered</small>
            <strong>${lastReport.coveredConcepts.length} / ${lastReport.coveredConcepts.length + lastReport.missingConcepts.length}</strong>
          </div>
        </div>

        <div class="dashboard-split">
          <div style="display:grid;gap:10px;align-content:start;">
            <div>
              <strong style="font-size:13px;color:var(--teal);">✓ Important Points Covered</strong>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${lastReport.coveredConcepts.length
                  ? lastReport.coveredConcepts.map(c => `<span class="badge badge-success">${escapeHtml(c)}</span>`).join('')
                  : '<small style="color:var(--muted);">No matching slide terms recorded in transcript.</small>'}
              </div>
            </div>
            <div>
              <strong style="font-size:13px;color:var(--amber);">△ Potentially Missing Concepts</strong>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                ${lastReport.missingConcepts.length
                  ? lastReport.missingConcepts.map(c => `<span class="badge badge-warning">${escapeHtml(c)}</span>`).join('')
                  : '<small style="color:var(--muted);">None — all extracted concepts were mentioned.</small>'}
              </div>
            </div>
          </div>

          <div style="padding:14px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border);">
            <strong style="font-size:13px;">Suggestions for Improvement</strong>
            <pre style="white-space:pre-wrap;font-family:var(--font-sans);font-size:12.5px;line-height:1.55;margin:8px 0 0;color:var(--text-secondary);">${escapeHtml(lastReport.aiSuggestions || '')}</pre>
          </div>
        </div>
      </section>
    ` : ''}

    ${isRunning ? `
      <div class="dashboard-split">
        <section class="card" style="display:grid;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              <small style="color:var(--muted);">SLIDE ${currentSlide} OF ${totalSlides}</small>
              <h3 style="margin:2px 0 0;font-size:16px;">${escapeHtml(slideData?.title || `Slide ${currentSlide}`)}</h3>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm" id="rehPrevSlideBtn" type="button" ${currentSlide <= 1 ? 'disabled' : ''}>← Prev</button>
              <button class="btn btn-primary btn-sm" id="rehNextSlideBtn" type="button" ${currentSlide >= totalSlides ? 'disabled' : ''}>Next →</button>
            </div>
          </div>

          <div class="preview-frame" style="background:#070b15;">
            <div style="width:100%;height:100%;display:grid;place-items:center;">
              ${slideData?.thumbnailHtml || `<span style="color:#94a3b8;">Slide ${currentSlide}</span>`}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted);">
            <span>Slide time: <strong style="color:var(--text);font-family:var(--font-mono);">${formatDuration(slideRehearsal?.durationSeconds || 0)}</strong></span>
            <span>Concept coverage: <strong style="color:var(--teal);">${slideRehearsal?.coveragePercent ?? 0}%</strong></span>
          </div>
        </section>

        <section class="card" style="display:grid;gap:12px;align-content:start;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <strong style="font-size:14px;">Spoken Explanation &amp; Transcript</strong>
            <button class="btn btn-sm ${micListening ? 'btn-danger' : 'btn-primary'}" id="rehMicBtn" type="button" ${!micSupported ? 'disabled title="Web Speech API unavailable in this browser"' : ''}>
              ${micListening ? '⏹ Stop Microphone' : '🎙 Listen &amp; Transcribe'}
            </button>
          </div>
          <textarea class="textarea" id="rehTranscriptBox" rows="6" placeholder="Speak into your microphone or type/paste your practice explanation here to check key concept coverage…">${escapeHtml(slideRehearsal?.transcript || '')}</textarea>

          <div>
            <strong style="font-size:12px;color:var(--muted);">KEY CONCEPTS ON THIS SLIDE</strong>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
              ${(slideRehearsal?.covered || []).map(c => `<span class="badge badge-success">✓ ${escapeHtml(c)}</span>`).join('')}
              ${(slideRehearsal?.missing || []).map(c => `<span class="badge">${escapeHtml(c)}</span>`).join('')}
              ${!(slideRehearsal?.concepts?.length) ? '<small style="color:var(--muted);">No text concepts extracted for this slide.</small>' : ''}
            </div>
          </div>
        </section>
      </div>
    ` : `
      <section class="card">
        <h3 style="margin:0 0 12px;font-size:16px;">Recent Practice Sessions</h3>
        ${pastRehearsals.length ? `
          <div class="presentation-list">
            ${pastRehearsals.slice(0, 6).map(r => `
              <div class="deck-row">
                <span class="badge badge-accent">${r.slidesPractised}/${r.totalSlides} slides</span>
                <div class="deck-info">
                  <strong>${escapeHtml(r.presentationName)}</strong>
                  <div class="deck-meta">
                    <span>Duration: ${formatDurationHuman(r.durationSeconds)}</span>
                    <span>•</span>
                    <span>Covered ${r.coveredConcepts?.length || 0} concepts</span>
                    <span>•</span>
                    <span>${formatRelativeDate(r.endedAt || r.startedAt)}</span>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty-block">
            <strong>Ready to practise?</strong>
            <span>Select a deck above and click <strong>Start Rehearsal</strong>. Works offline in Local Mode with optional AI coaching.</span>
          </div>
        `}
      </section>
    `}
  `;

  container.querySelector('#rehDeckSelect')?.addEventListener('change', e => onSelectDeck?.(e.target.value));
  container.querySelector('#rehStartBtn')?.addEventListener('click', () => onStart?.());
  container.querySelector('#rehPauseBtn')?.addEventListener('click', () => onTogglePause?.());
  container.querySelector('#rehStopBtn')?.addEventListener('click', () => onStop?.());
  container.querySelector('#rehPrevSlideBtn')?.addEventListener('click', () => onChangeSlide?.(currentSlide - 1));
  container.querySelector('#rehNextSlideBtn')?.addEventListener('click', () => onChangeSlide?.(currentSlide + 1));
  container.querySelector('#rehMicBtn')?.addEventListener('click', () => onToggleMic?.());
  container.querySelector('#rehTranscriptBox')?.addEventListener('input', e => onTranscriptChange?.(currentSlide, e.target.value));
  container.querySelector('#rehDismissReportBtn')?.addEventListener('click', () => onDismissReport?.());
}
