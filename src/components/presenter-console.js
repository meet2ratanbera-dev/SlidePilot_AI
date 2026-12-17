import { SPEAKER_NOTE_STYLES, VOICE_LANGUAGES } from '../utils/constants.js';
import { escapeHtml, formatDuration } from '../utils/helpers.js';
import { PEN_COLORS, PEN_TOOLS, renderStrokesToCanvas } from '../modules/annotation-renderer.js';
import { renderSlideThumbnails } from './slide-thumbnails.js';
import { clientPointToNormalizedSlide, getRenderedSlideContentRect } from '../utils/slide-geometry.js';

export function createPresenterConsoleView(container, callbacks) {
  let overviewOpen = false;
  let thumbQuery = '';
  let lastDeck = null;
  let bookmarks = [];
  let lastState = { current: 1, total: 1, title: '', notes: '', paused: false };
  let lastTimers = { totalElapsedSec: 0, slideElapsedSec: 0, timerPaused: false, targetMinutes: 0 };
  let lastLaser = { active: false, visible: false, size: 'md', x: 0.5, y: 0.5, pxSize: 16 };
  let lastAnnotation = { active: false, tool: 'freehand', color: PEN_COLORS[0], strokes: [], draftStroke: null };
  let lastSpotlight = { active: false, x: 0.5, y: 0.5, radius: 0.16, dimOpacity: 0.72 };
  let lastVoice = { enabled: false, status: 'Voice controls ready.', language: 'en-IN', ttsEnabled: true };

  function renderScaffold(deckMeta) {
    bookmarks = Array.isArray(deckMeta?.bookmarks) ? [...deckMeta.bookmarks] : [];
    container.innerHTML = `
      <section class="presenter-shell" aria-live="polite">
        <div class="presenter-topbar">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <span class="live-indicator"><i></i> LIVE PRESENTER VIEW</span>
            <span class="badge">${escapeHtml((deckMeta?.fileType || 'PPTX').toUpperCase())}</span>
            <strong id="pcDeckName" style="font-size:15px;">${escapeHtml(deckMeta?.name || 'Presentation')}</strong>
          </div>
          <div class="timer-cluster">
            <div class="timer-pill" title="Total presentation duration"><small>Total</small><span id="pcTotalTimer">00:00</span></div>
            <div class="timer-pill" title="Current slide duration"><small>Slide</small><span id="pcSlideTimer">00:00</span></div>
            <label class="timer-pill" title="Optional target duration in minutes" style="gap:5px;">
              <small>Target (m)</small>
              <input id="pcTargetMinutes" type="number" min="0" max="240" value="0" style="width:46px;background:transparent;border:0;outline:none;text-align:center;" />
            </label>
            <button class="btn btn-sm" id="pcToggleTimerBtn" type="button">Pause timer</button>
            <button class="btn btn-sm" id="pcRemoteBtn" type="button" title="Pair smartphone remote">📱 Connect Smartphone</button>
            <button class="btn btn-danger btn-sm" id="pcEndBtn" type="button">End presentation</button>
          </div>
        </div>

        <div class="presenter-grid">
          <div class="stage-preview-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;color:#e2e8f0;">
              <div style="min-width:0;">
                <span style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.08em;">Current Slide</span>
                <div id="pcCurrentTitle" style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Loading…</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button class="btn btn-sm" id="pcBookmarkBtn" type="button" title="Bookmark slide (B)">☆ Bookmark</button>
                <span class="badge" id="pcCounterBadge" style="background:rgba(255,255,255,0.08);color:#fff;">Slide 1 / 1</span>
              </div>
            </div>

            <div class="preview-frame" id="pcPreviewFrame">
              <div id="pcCurrentSlideContent" style="width:100%;height:100%;display:grid;place-items:center;"></div>
              <canvas class="preview-overlay-canvas" id="pcAnnotationCanvas" width="960" height="540"></canvas>
              <div class="preview-spotlight-overlay hidden" id="pcSpotlightOverlay"></div>
              <div class="preview-laser-dot hidden" id="pcLaserDot"></div>
            </div>

            <div class="progress-bar-track"><div class="progress-bar-fill" id="pcProgressFill"></div></div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div id="pcScreenTip" style="font-size:11px;color:#94a3b8;">Projector window active. Speaker notes stay private here.</div>
              <div id="pcBookmarksBar" style="display:flex;gap:4px;flex-wrap:wrap;"></div>
            </div>
          </div>

          <div class="presenter-right-col">
            <div class="next-preview-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:0.06em;">NEXT SLIDE PREVIEW</span>
                <span id="pcNextSlideLabel" style="font-size:11px;color:var(--muted);">Slide 2</span>
              </div>
              <div class="next-preview-frame" id="pcNextSlideFrame">
                <span style="color:#94a3b8;font-size:12px;">Loading next slide…</span>
              </div>
            </div>

            <div class="notes-panel">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;">
                <span style="font-size:11px;font-weight:700;color:var(--muted);letter-spacing:0.06em;">PRIVATE SPEAKER NOTES</span>
                <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                  <select class="select" id="pcNotesStyle" style="width:auto;padding:4px 8px;font-size:11px;" aria-label="Speaker note generation style">
                    ${SPEAKER_NOTE_STYLES.map(s => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join('')}
                  </select>
                  <button class="btn btn-sm" id="pcGenNotesBtn" type="button">✦ Generate</button>
                  <button class="btn btn-sm" id="pcReadNotesBtn" type="button" title="Read notes aloud">🔊</button>
                  <button class="btn btn-sm" id="pcCopyNotesBtn" type="button" title="Copy notes">Copy</button>
                  <button class="btn btn-sm" id="pcExportNotesBtn" type="button" title="Export all speaker notes as .txt">Export .txt</button>
                  <button class="btn btn-primary btn-sm" id="pcSaveNotesBtn" type="button">Save</button>
                </div>
              </div>
              <textarea class="textarea notes-textarea" id="pcNotesInput" placeholder="Write or generate private speaker notes for this slide…"></textarea>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                <span style="font-size:11px;color:var(--muted);">Quick AI:</span>
                <button class="btn btn-sm" type="button" data-pc-ai="explain">Explain</button>
                <button class="btn btn-sm" type="button" data-pc-ai="summarize">Summarize</button>
                <button class="btn btn-sm" type="button" data-pc-ai="keypoints">Key Points</button>
                <button class="btn btn-sm" type="button" data-pc-ai="diagram">Diagram</button>
              </div>
              <div id="pcAiSnippet" class="hidden" style="font-size:12px;padding:10px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);max-height:130px;overflow:auto;"></div>
            </div>
          </div>
        </div>

        <div class="presenter-toolbar">
          <div class="tool-group">
            <button class="btn" id="pcPrevBtn" type="button">← Previous</button>
            <button class="btn btn-primary" id="pcNextBtn" type="button">Next →</button>
          </div>

          <div class="tool-group">
            <button class="btn btn-sm" id="pcZoomOutBtn" type="button" title="Zoom out (-)">−</button>
            <button class="btn btn-sm" id="pcZoomResetBtn" type="button" title="Reset zoom (0)">100%</button>
            <button class="btn btn-sm" id="pcZoomInBtn" type="button" title="Zoom in (+)">＋</button>
            <button class="btn btn-sm" id="pcPanLeft" type="button" aria-label="Pan left">←</button>
            <button class="btn btn-sm" id="pcPanUp" type="button" aria-label="Pan up">↑</button>
            <button class="btn btn-sm" id="pcPanDown" type="button" aria-label="Pan down">↓</button>
            <button class="btn btn-sm" id="pcPanRight" type="button" aria-label="Pan right">→</button>
          </div>

          <div class="tool-group">
            <button class="btn btn-sm" id="pcLaserBtn" type="button" title="Laser Pointer (L)">🔴 Laser</button>
            <button class="btn btn-sm" id="pcPenBtn" type="button" title="Digital Pen (D)">✏️ Pen</button>
            <button class="btn btn-sm" id="pcSpotlightBtn" type="button" title="Spotlight (S)">🔦 Spotlight</button>
            <button class="btn btn-sm" id="pcOverviewBtn" type="button" title="Slide Overview (G)">⊞ Overview</button>
            <button class="btn btn-sm" id="pcPauseBtn" type="button" title="Pause Projector (P)">Ⅱ Pause</button>
          </div>
        </div>

        <div class="tool-subbar hidden" id="pcToolSubbar"></div>

        <div class="voice-console-bar">
          <button class="btn voice-pulse-btn" id="pcVoiceBtn" type="button">🎙 Start voice controls</button>
          <select class="select" id="pcVoiceLang" style="width:auto;" aria-label="Voice recognition language">
            ${VOICE_LANGUAGES.map(l => `<option value="${l.code}">${escapeHtml(l.label)}</option>`).join('')}
          </select>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
            <input id="pcTtsToggle" type="checkbox" checked />
            <span>Spoken confirmation</span>
          </label>
          <span id="pcVoiceStatus" style="font-size:12px;color:var(--text-secondary);flex:1;min-width:180px;">Voice controls ready.</span>
        </div>

        <div class="thumbnail-overview hidden" id="pcOverviewDrawer"></div>
      </section>
    `;

    bindEvents();
    renderBookmarksBar();
  }

  function renderBookmarksBar() {
    const bar = container.querySelector('#pcBookmarksBar');
    const btn = container.querySelector('#pcBookmarkBtn');
    if (btn) {
      const isMarked = bookmarks.includes(lastState.current);
      btn.textContent = isMarked ? '★ Bookmarked' : '☆ Bookmark';
      btn.classList.toggle('btn-primary', isMarked);
    }
    if (!bar) return;
    if (!bookmarks.length) {
      bar.innerHTML = '';
      return;
    }
    bar.innerHTML = `
      <span style="font-size:11px;color:#94a3b8;">Bookmarks:</span>
      ${bookmarks.map(n => `<button class="btn btn-sm" type="button" data-bm-slide="${n}" style="padding:2px 7px;font-size:11px;">#${n}</button>`).join('')}
    `;
    bar.querySelectorAll('[data-bm-slide]').forEach(el => {
      el.addEventListener('click', () => callbacks.onGoToSlide?.(Number(el.dataset.bmSlide)));
    });
  }

  function bindEvents() {
    container.querySelector('#pcEndBtn').addEventListener('click', () => callbacks.onEnd?.());
    container.querySelector('#pcRemoteBtn').addEventListener('click', () => callbacks.onOpenRemote?.());
    container.querySelector('#pcToggleTimerBtn').addEventListener('click', () => callbacks.onToggleTimer?.());
    container.querySelector('#pcTargetMinutes').addEventListener('change', e => callbacks.onTargetMinutes?.(Number(e.target.value)));
    container.querySelector('#pcPrevBtn').addEventListener('click', () => callbacks.onPrev?.());
    container.querySelector('#pcNextBtn').addEventListener('click', () => callbacks.onNext?.());
    container.querySelector('#pcZoomOutBtn').addEventListener('click', () => callbacks.onZoom?.(0.8));
    container.querySelector('#pcZoomInBtn').addEventListener('click', () => callbacks.onZoom?.(1.25));
    container.querySelector('#pcZoomResetBtn').addEventListener('click', () => callbacks.onZoomReset?.());
    container.querySelector('#pcPanLeft').addEventListener('click', () => callbacks.onPan?.(-1, 0));
    container.querySelector('#pcPanRight').addEventListener('click', () => callbacks.onPan?.(1, 0));
    container.querySelector('#pcPanUp').addEventListener('click', () => callbacks.onPan?.(0, -1));
    container.querySelector('#pcPanDown').addEventListener('click', () => callbacks.onPan?.(0, 1));
    container.querySelector('#pcLaserBtn').addEventListener('click', () => callbacks.onToggleLaser?.());
    container.querySelector('#pcPenBtn').addEventListener('click', () => callbacks.onTogglePen?.());
    container.querySelector('#pcSpotlightBtn').addEventListener('click', () => callbacks.onToggleSpotlight?.());
    container.querySelector('#pcPauseBtn').addEventListener('click', () => callbacks.onTogglePause?.());
    container.querySelector('#pcBookmarkBtn').addEventListener('click', async () => {
      const updated = await callbacks.onToggleBookmark?.(lastState.current);
      if (Array.isArray(updated)) {
        bookmarks = updated;
        renderBookmarksBar();
      }
    });
    container.querySelector('#pcOverviewBtn').addEventListener('click', () => {
      overviewOpen = !overviewOpen;
      container.querySelector('#pcOverviewBtn').classList.toggle('btn-primary', overviewOpen);
      container.querySelector('#pcOverviewDrawer').classList.toggle('hidden', !overviewOpen);
      if (overviewOpen) refreshOverview();
    });

    const notesInput = container.querySelector('#pcNotesInput');
    const styleSelect = container.querySelector('#pcNotesStyle');
    container.querySelector('#pcSaveNotesBtn').addEventListener('click', () => {
      callbacks.onSaveNotes?.(lastState.current, notesInput.value);
    });
    container.querySelector('#pcGenNotesBtn').addEventListener('click', () => {
      callbacks.onGenerateNotes?.(lastState.current, styleSelect?.value || 'short');
    });
    container.querySelector('#pcReadNotesBtn').addEventListener('click', () => {
      callbacks.onReadNotes?.(notesInput.value);
    });
    container.querySelector('#pcCopyNotesBtn').addEventListener('click', () => {
      callbacks.onCopyNotes?.(notesInput.value);
    });
    container.querySelector('#pcExportNotesBtn').addEventListener('click', () => {
      callbacks.onExportNotes?.();
    });

    container.querySelectorAll('[data-pc-ai]').forEach(btn => {
      btn.addEventListener('click', () => callbacks.onQuickAi?.(btn.dataset.pcAi));
    });

    container.querySelector('#pcVoiceBtn').addEventListener('click', () => callbacks.onToggleVoice?.());
    container.querySelector('#pcVoiceLang').addEventListener('change', e => callbacks.onVoiceLangChange?.(e.target.value));
    container.querySelector('#pcTtsToggle').addEventListener('change', e => callbacks.onVoiceTtsChange?.(e.target.checked));

    const frame = container.querySelector('#pcPreviewFrame');
    let pointerDown = false;
    const toNorm = event => {
      const contentRect = getRenderedSlideContentRect(frame);
      return clientPointToNormalizedSlide(event.clientX, event.clientY, contentRect);
    };

    frame.addEventListener('pointerdown', event => {
      const pos = toNorm(event);
      pointerDown = true;
      if (lastAnnotation.active) {
        frame.setPointerCapture(event.pointerId);
        callbacks.onPenDown?.(lastState.current, pos.x, pos.y);
      } else if (lastSpotlight.active) {
        callbacks.onSpotlightMove?.(pos.x, pos.y);
      } else if (lastLaser.active) {
        callbacks.onLaserMove?.(pos.x, pos.y);
      }
    });

    frame.addEventListener('pointermove', event => {
      const pos = toNorm(event);
      if (lastAnnotation.active && pointerDown) {
        callbacks.onPenMove?.(lastState.current, pos.x, pos.y);
      } else if (lastSpotlight.active && pointerDown) {
        callbacks.onSpotlightMove?.(pos.x, pos.y);
      } else if (lastLaser.active) {
        callbacks.onLaserMove?.(pos.x, pos.y);
      }
    });

    const endPointer = () => {
      if (pointerDown && lastAnnotation.active) {
        callbacks.onPenUp?.(lastState.current);
      }
      pointerDown = false;
    };
    frame.addEventListener('pointerup', endPointer);
    frame.addEventListener('pointercancel', endPointer);
    frame.addEventListener('pointerleave', () => {
      if (lastLaser.active) callbacks.onLaserHide?.();
    });
  }

  function refreshOverview() {
    const drawer = container.querySelector('#pcOverviewDrawer');
    if (!drawer || !overviewOpen || !lastDeck) return;
    renderSlideThumbnails(drawer, {
      slides: lastDeck.slides,
      currentSlide: lastState.current,
      searchQuery: thumbQuery,
      onSearch: q => {
        thumbQuery = q;
        refreshOverview();
      },
      onSelectSlide: slideNum => callbacks.onGoToSlide?.(slideNum),
    });
  }

  function renderSubbar() {
    const subbar = container.querySelector('#pcToolSubbar');
    if (!subbar) return;
    const parts = [];
    if (lastLaser.active) {
      parts.push(`
        <span style="font-size:12px;font-weight:600;">Laser Size:</span>
        ${['sm', 'md', 'lg'].map(s => `<button class="btn btn-sm ${lastLaser.size === s ? 'btn-primary' : ''}" type="button" data-laser-size="${s}">${s.toUpperCase()}</button>`).join('')}
      `);
    }
    if (lastAnnotation.active) {
      parts.push(`
        <span style="font-size:12px;font-weight:600;">Pen Tool:</span>
        ${PEN_TOOLS.map(t => `<button class="btn btn-sm ${lastAnnotation.tool === t ? 'btn-primary' : ''}" type="button" data-pen-tool="${t}">${t}</button>`).join('')}
        <span style="display:inline-flex;gap:5px;align-items:center;margin-left:6px;">
          ${PEN_COLORS.map(c => `<button class="color-swatch ${lastAnnotation.color === c ? 'active' : ''}" type="button" data-pen-color="${c}" style="background:${c};" aria-label="Color ${c}"></button>`).join('')}
        </span>
        <span style="display:inline-flex;gap:4px;align-items:center;margin-left:6px;">
          ${[2, 4, 8].map(w => `<button class="btn btn-sm ${(lastAnnotation.width || 3) === w ? 'btn-primary' : ''}" type="button" data-pen-width="${w}" style="padding:2px 7px;">${w === 2 ? 'Thin' : w === 4 ? 'Med' : 'Thick'}</button>`).join('')}
        </span>
        <button class="btn btn-sm" type="button" data-pen-undo>Undo</button>
        <button class="btn btn-danger btn-sm" type="button" data-pen-clear>Clear Slide</button>
      `);
    }
    if (lastSpotlight.active) {
      parts.push(`
        <label style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;">
          Spotlight Radius
          <input id="pcSpotRadius" type="range" min="0.08" max="0.34" step="0.02" value="${lastSpotlight.radius}" />
        </label>
      `);
    }

    if (!parts.length) {
      subbar.classList.add('hidden');
      subbar.innerHTML = '';
      return;
    }

    subbar.classList.remove('hidden');
    subbar.innerHTML = parts.join('');
    subbar.querySelectorAll('[data-laser-size]').forEach(btn => btn.addEventListener('click', () => callbacks.onLaserSize?.(btn.dataset.laserSize)));
    subbar.querySelectorAll('[data-pen-tool]').forEach(btn => btn.addEventListener('click', () => callbacks.onPenTool?.(btn.dataset.penTool)));
    subbar.querySelectorAll('[data-pen-color]').forEach(btn => btn.addEventListener('click', () => callbacks.onPenColor?.(btn.dataset.penColor)));
    subbar.querySelectorAll('[data-pen-width]').forEach(btn => btn.addEventListener('click', () => callbacks.onPenWidth?.(Number(btn.dataset.penWidth))));
    subbar.querySelector('[data-pen-undo]')?.addEventListener('click', () => callbacks.onPenUndo?.(lastState.current));
    subbar.querySelector('[data-pen-clear]')?.addEventListener('click', () => callbacks.onPenClear?.(lastState.current));
    subbar.querySelector('#pcSpotRadius')?.addEventListener('input', e => callbacks.onSpotlightRadius?.(Number(e.target.value)));
  }

  return {
    mount(deckMeta, extractedDeck) {
      lastDeck = extractedDeck;
      renderScaffold(deckMeta);
    },
    setDeck(extractedDeck) {
      lastDeck = extractedDeck;
      this.updateSlideState(lastState);
      refreshOverview();
    },
    setBookmarks(nextBookmarks = []) {
      bookmarks = Array.isArray(nextBookmarks) ? [...nextBookmarks] : [];
      renderBookmarksBar();
    },
    updateSlideState(state, customNotesMap = null) {
      lastState = { ...lastState, ...state };
      const titleEl = container.querySelector('#pcCurrentTitle');
      if (!titleEl) return;

      titleEl.textContent = lastState.title || `Slide ${lastState.current}`;
      container.querySelector('#pcCounterBadge').textContent = `Slide ${lastState.current} / ${lastState.total || 1}`;
      const pct = lastState.total ? (lastState.current / lastState.total) * 100 : 0;
      container.querySelector('#pcProgressFill').style.width = `${pct}%`;
      container.querySelector('#pcPrevBtn').disabled = lastState.current <= 1;
      container.querySelector('#pcNextBtn').disabled = lastState.total > 0 && lastState.current >= lastState.total;

      const currentSlideData = lastDeck?.slides?.[lastState.current - 1];
      const nextSlideData = lastDeck?.slides?.[lastState.current];
      const curPreview = container.querySelector('#pcCurrentSlideContent');
      const nextPreview = container.querySelector('#pcNextSlideFrame');
      if (curPreview) {
        curPreview.innerHTML = currentSlideData?.thumbnailHtml || `<span style="color:#94a3b8;">Slide ${lastState.current}</span>`;
      }
      if (nextPreview) {
        nextPreview.innerHTML = nextSlideData?.thumbnailHtml || `<span style="color:#94a3b8;font-size:12px;">End of presentation</span>`;
      }
      container.querySelector('#pcNextSlideLabel').textContent = nextSlideData
        ? `Slide ${nextSlideData.slideNumber}`
        : 'Final slide';

      const notesInput = container.querySelector('#pcNotesInput');
      if (notesInput && document.activeElement !== notesInput) {
        const savedCustom = customNotesMap?.[lastState.current];
        notesInput.value = savedCustom ?? currentSlideData?.notes ?? lastState.notes ?? '';
      }

      const pauseBtn = container.querySelector('#pcPauseBtn');
      if (pauseBtn) {
        pauseBtn.textContent = lastState.paused ? '▶ Resume' : 'Ⅱ Pause';
        pauseBtn.classList.toggle('btn-primary', Boolean(lastState.paused));
      }
      renderBookmarksBar();
      refreshOverview();
    },
    updateTimers(timers) {
      lastTimers = timers;
      const totalEl = container.querySelector('#pcTotalTimer');
      const slideEl = container.querySelector('#pcSlideTimer');
      const toggleBtn = container.querySelector('#pcToggleTimerBtn');
      if (totalEl) totalEl.textContent = formatDuration(timers.totalElapsedSec);
      if (slideEl) slideEl.textContent = formatDuration(timers.slideElapsedSec);
      if (toggleBtn) toggleBtn.textContent = timers.timerPaused ? 'Resume timer' : 'Pause timer';
    },
    setScreenTip(text) {
      const tip = container.querySelector('#pcScreenTip');
      if (tip) tip.textContent = text;
    },
    setNotesValue(text) {
      const notesInput = container.querySelector('#pcNotesInput');
      if (notesInput) notesInput.value = text;
    },
    setAiSnippet(html, visible = true) {
      const box = container.querySelector('#pcAiSnippet');
      if (!box) return;
      box.innerHTML = html;
      box.classList.toggle('hidden', !visible);
    },
    updateTools({ laser, annotation, spotlight }) {
      if (laser) lastLaser = laser;
      if (annotation) lastAnnotation = annotation;
      if (spotlight) lastSpotlight = spotlight;

      container.querySelector('#pcLaserBtn')?.classList.toggle('btn-primary', lastLaser.active);
      container.querySelector('#pcPenBtn')?.classList.toggle('btn-primary', lastAnnotation.active);
      container.querySelector('#pcSpotlightBtn')?.classList.toggle('btn-primary', lastSpotlight.active);

      const frame = container.querySelector('#pcPreviewFrame');
      frame?.classList.toggle('interactive-tool', lastLaser.active || lastAnnotation.active || lastSpotlight.active);

      const dot = container.querySelector('#pcLaserDot');
      const contentBox = frame ? getRenderedSlideContentRect(frame) : null;
      const frameBox = frame ? frame.getBoundingClientRect() : null;
      const boxLeft = contentBox && frameBox ? contentBox.left - frameBox.left : 0;
      const boxTop = contentBox && frameBox ? contentBox.top - frameBox.top : 0;
      const boxWidth = contentBox ? contentBox.width : (frameBox?.width || 1);
      const boxHeight = contentBox ? contentBox.height : (frameBox?.height || 1);

      const syncOverlayBox = el => {
        if (!el || !frameBox) return;
        el.style.left = `${boxLeft}px`;
        el.style.top = `${boxTop}px`;
        el.style.width = `${boxWidth}px`;
        el.style.height = `${boxHeight}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
      };

      if (dot) {
        dot.classList.toggle('hidden', !(lastLaser.active && lastLaser.visible));
        dot.style.left = `${boxLeft + lastLaser.x * boxWidth}px`;
        dot.style.top = `${boxTop + lastLaser.y * boxHeight}px`;
        const size = lastLaser.cursorOnly ? 12 : (lastLaser.pxSize || 16);
        dot.style.width = `${size}px`;
        dot.style.height = `${size}px`;
        if (lastLaser.cursorOnly && lastLaser.color) {
          dot.style.background = lastLaser.color;
          dot.style.boxShadow = `0 0 0 2px #fff, 0 0 10px ${lastLaser.color}`;
        } else {
          dot.style.background = '';
          dot.style.boxShadow = '';
        }
      }

      const spotOverlay = container.querySelector('#pcSpotlightOverlay');
      if (spotOverlay) {
        syncOverlayBox(spotOverlay);
        spotOverlay.classList.toggle('hidden', !lastSpotlight.active);
        if (lastSpotlight.active) {
          const pctX = lastSpotlight.x * 100;
          const pctY = lastSpotlight.y * 100;
          const rPct = lastSpotlight.radius * 100;
          spotOverlay.style.background = `radial-gradient(circle at ${pctX}% ${pctY}%, transparent ${rPct}%, rgba(4, 7, 18, ${lastSpotlight.dimOpacity}) ${rPct + 7}%)`;
        }
      }

      const canvas = container.querySelector('#pcAnnotationCanvas');
      if (canvas) {
        syncOverlayBox(canvas);
        renderStrokesToCanvas(canvas, lastAnnotation.strokes || [], lastAnnotation.draftStroke || null);
      }

      renderSubbar();
    },
    updateVoice(voiceState) {
      lastVoice = { ...lastVoice, ...voiceState };
      const btn = container.querySelector('#pcVoiceBtn');
      const langSel = container.querySelector('#pcVoiceLang');
      const ttsToggle = container.querySelector('#pcTtsToggle');
      const statusEl = container.querySelector('#pcVoiceStatus');
      if (btn) {
        btn.classList.toggle('listening', Boolean(lastVoice.enabled));
        btn.textContent = lastVoice.enabled ? '⏹ Stop voice controls' : '🎙 Start voice controls';
      }
      if (langSel && lastVoice.language) langSel.value = lastVoice.language;
      if (ttsToggle) ttsToggle.checked = Boolean(lastVoice.ttsEnabled);
      if (statusEl && lastVoice.status) statusEl.textContent = lastVoice.status;
    },
    toggleOverviewExternal() {
      container.querySelector('#pcOverviewBtn')?.click();
    },
    setRemoteStatus(connectedCount = 0, pendingCount = 0) {
      const btn = container.querySelector('#pcRemoteBtn');
      if (!btn) return;
      if (pendingCount > 0) {
        btn.textContent = `📱 Approve Phone (${pendingCount})`;
        btn.classList.add('btn-primary');
      } else if (connectedCount > 0) {
        btn.textContent = `📱 Smartphone (${connectedCount})`;
        btn.classList.add('btn-primary');
      } else {
        btn.textContent = '📱 Connect Smartphone';
        btn.classList.remove('btn-primary');
      }
    },
  };
}
