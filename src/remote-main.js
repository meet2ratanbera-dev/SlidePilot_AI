import { escapeHtml, formatDuration } from './utils/helpers.js';
import { createSmartphoneTransport, fetchWithTimeout, normalizeBackendOrigin } from './services/remote-transport.js';
import logoUrl from '../slidepilotai-logo.svg';

const root = document.querySelector('#remoteApp');
const PEN_COLORS = ['#f43f5e', '#38bdf8', '#facc15', '#34d399'];

function getInitialBackendOrigin() {
  try {
    const param = new URLSearchParams(window.location.search).get('backend');
    if (param) return normalizeBackendOrigin(param, window.location.origin);
  } catch {}
  return window.location.origin;
}

let session = null; // { sessionId, deviceId, remoteToken, deviceName, status, state }
let transport = null;
let backendOrigin = getInitialBackendOrigin();
let theme = localStorage.getItem('slidepilot-remote-theme') || 'dark';
let pointerMode = 'laser'; // 'laser' | 'freehand' | 'highlighter' | 'eraser' | 'spotlight'
let penColor = PEN_COLORS[0];
let showNotes = true;
let showQrScanner = false;
let confirmEndPending = false;
let connectionStatus = 'disconnected'; // 'disconnected' | 'pending' | 'connected' | 'reconnecting' | 'error'
let statusMessage = '';
let wakeLock = null;
let qrStream = null;
let qrScanTimer = null;

function applyTheme() {
  document.body.classList.toggle('light', theme === 'light');
  localStorage.setItem('slidepilot-remote-theme', theme);
}

function haptic(ms = 15) {
  try { navigator.vibrate?.(ms); } catch {}
}

async function acquireWakeLock() {
  if (!('wakeLock' in navigator) || wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {}
}

async function releaseWakeLock() {
  try { await wakeLock?.release(); } catch {}
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session?.status === 'approved') {
    acquireWakeLock();
  }
});

function stopQrScanner() {
  clearInterval(qrScanTimer);
  qrScanTimer = null;
  if (qrStream) {
    qrStream.getTracks().forEach(t => t.stop());
    qrStream = null;
  }
  showQrScanner = false;
}

async function startQrScanner() {
  if (!navigator.mediaDevices?.getUserMedia) {
    statusMessage = 'Camera access is unavailable in this browser. Enter the 6-digit code manually.';
    render();
    return;
  }
  if (!('BarcodeDetector' in window)) {
    statusMessage = 'In-browser QR scanning is not supported here. Scan with your phone camera app or enter the 6-digit code.';
    render();
    return;
  }

  showQrScanner = true;
  statusMessage = '';
  render();

  try {
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = root.querySelector('#qrVideoPreview');
    if (!video) return;
    video.srcObject = qrStream;
    await video.play();

    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    qrScanTimer = setInterval(async () => {
      if (!video || video.readyState < 2) return;
      try {
        const codes = await detector.detect(video);
        if (codes?.[0]?.rawValue) {
          const val = codes[0].rawValue.trim();
          stopQrScanner();
          if (/^https?:\/\//i.test(val)) {
            const parsed = new URL(val);
            if (parsed.origin !== window.location.origin) {
              window.location.href = parsed.toString();
              return;
            }
          }
          const digits = val.match(/\b(\d{6})\b/);
          if (digits?.[1]) {
            await pairWithCode(digits[1]);
          } else {
            statusMessage = 'QR code opened. Enter the 6-digit code shown on the laptop.';
            render();
          }
        }
      } catch {}
    }, 350);
  } catch {
    stopQrScanner();
    statusMessage = 'Could not access camera. Check permissions or enter the 6-digit code manually.';
    render();
  }
}

function detectDeviceLabel() {
  const ua = navigator.userAgent || '';
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return /chrome/i.test(ua) ? 'Android Chrome' : 'Android Browser';
  return 'Mobile Browser';
}

async function pairWithCode(rawCode, customDeviceName = '', customBackendUrl = '') {
  const cleanCode = String(rawCode || '').replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    statusMessage = 'Enter the 6-digit pairing code displayed on the laptop.';
    render();
    return;
  }

  try {
    backendOrigin = normalizeBackendOrigin(customBackendUrl, backendOrigin || window.location.origin);
  } catch (err) {
    statusMessage = err.message;
    render();
    return;
  }

  statusMessage = 'Connecting…';
  render();

  try {
    const isRemoteHttps = backendOrigin !== window.location.origin && backendOrigin.startsWith('https://');
    const res = await fetchWithTimeout(
      `${backendOrigin}/api/remote/pair`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingCode: cleanCode,
          deviceName: customDeviceName || detectDeviceLabel(),
        }),
      },
      isRemoteHttps ? 25_000 : 12_000
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Pairing failed.');

    session = data;
    connectionStatus = data.status === 'approved' ? 'connected' : 'pending';
    statusMessage = '';
    haptic(20);

    transport?.disconnect();
    transport = createSmartphoneTransport({
      backendOrigin,
      sessionId: data.sessionId,
      remoteToken: data.remoteToken,
      onApproved: approvedState => {
        if (!session) return;
        const wasApproved = session.status === 'approved';
        session.status = 'approved';
        if (approvedState) session.state = approvedState;
        connectionStatus = 'connected';
        statusMessage = '';
        if (!wasApproved) {
          acquireWakeLock();
          haptic(25);
          render();
        }
      },
      onRejected: reason => {
        transport = null;
        session = null;
        connectionStatus = 'error';
        statusMessage = reason || 'Connection declined by presenter.';
        releaseWakeLock();
        render();
      },
      onDisconnected: reason => {
        transport = null;
        session = null;
        connectionStatus = 'error';
        statusMessage = reason || 'Disconnected from presentation.';
        releaseWakeLock();
        render();
      },
      onStateUpdate: nextState => {
        if (!session) return;
        const prev = session.state || {};
        const structuralChanged =
          prev.current !== nextState.current ||
          prev.total !== nextState.total ||
          prev.title !== nextState.title ||
          prev.notes !== nextState.notes ||
          Boolean(prev.paused) !== Boolean(nextState.paused) ||
          prev.screenMode !== nextState.screenMode ||
          nextState.currentPreview !== undefined ||
          nextState.nextPreview !== undefined;
        session.state = { ...prev, ...nextState };
        if (session.status === 'approved') {
          const statusChanged = connectionStatus !== 'connected';
          connectionStatus = 'connected';
          const timerEl = root.querySelector('#remElapsedTimer');
          if (!structuralChanged && !statusChanged && timerEl) {
            timerEl.textContent = `⏱ ${formatDuration(session.state.totalElapsedSec || 0)}`;
          } else {
            render();
          }
        }
      },
      onStatusChange: ({ transportState, detail }) => {
        if (!session || session.status !== 'approved') return;
        if (transportState === 'reconnecting') {
          connectionStatus = 'reconnecting';
          statusMessage = detail;
          render();
        } else if (transportState === 'connected') {
          connectionStatus = 'connected';
          statusMessage = '';
          render();
        }
      },
    });

    if (session.status === 'approved') {
      acquireWakeLock();
    }
    render();
  } catch (err) {
    connectionStatus = 'error';
    statusMessage =
      err?.name === 'AbortError'
        ? 'Connection timed out. Check Wi-Fi, Windows Firewall, or backend URL.'
        : err.message || 'Could not reach laptop server. Check Wi-Fi and firewall.';
    render();
  }
}

async function sendRemoteCommand(command) {
  if (!transport || session?.status !== 'approved') return;
  haptic(12);
  await transport.sendCommand(command);
}

function renderConnectionScreen() {
  root.innerHTML = `
    <header class="remote-header">
      <div style="display:flex;align-items:center;gap:10px;">
        <img src="${logoUrl}" alt="SlidePilot AI" style="width:34px;height:34px;border-radius:10px;" />
        <div>
          <strong style="font-size:15px;">SlidePilot AI</strong>
          <div style="font-size:11px;color:var(--muted);">Smartphone Remote v3.0</div>
        </div>
      </div>
      <button class="btn btn-icon btn-sm" id="remThemeBtn" type="button" aria-label="Toggle theme">${theme === 'light' ? '☾' : '☼'}</button>
    </header>

    ${showQrScanner ? `
      <section class="card" style="display:grid;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>Scan Laptop QR Code</strong>
          <button class="btn btn-sm" id="closeQrBtn" type="button">Cancel</button>
        </div>
        <video class="remote-qr-video" id="qrVideoPreview" playsinline muted></video>
      </section>
    ` : ''}

    <section class="card" style="display:grid;gap:14px;">
      <div>
        <span class="badge badge-accent">WIRELESS PRESENTER</span>
        <h2 style="margin:8px 0 4px;font-size:21px;">Connect to Presentation</h2>
        <p style="margin:0;color:var(--muted);font-size:13px;">Enter the 6-digit single-use pairing code shown on your laptop.</p>
      </div>

      <form id="pairForm" style="display:grid;gap:12px;">
        <input class="input remote-code-input" id="pairCodeInput" type="text" inputmode="numeric" maxlength="7" placeholder="482 916" autocomplete="one-time-code" required aria-label="6-digit pairing code" />
        <input class="input" id="pairDeviceName" type="text" maxlength="50" placeholder="Device name (e.g. ${escapeHtml(detectDeviceLabel())})" value="${escapeHtml(detectDeviceLabel())}" aria-label="Device name" />
        <details style="font-size:12px;color:var(--muted);">
          <summary style="cursor:pointer;">Internet Mode / Custom Backend URL (optional)</summary>
          <input class="input" id="pairBackendUrl" type="url" placeholder="https://your-slidepilot-api.example.com" value="${backendOrigin !== window.location.origin ? escapeHtml(backendOrigin) : ''}" style="margin-top:8px;" />
        </details>
        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;">
          <button class="btn btn-primary" type="submit" style="min-height:48px;font-size:15px;">Connect →</button>
          <button class="btn" id="scanQrBtn" type="button" style="min-height:48px;">📷 Scan QR</button>
        </div>
      </form>

      ${statusMessage ? `<p id="pairError" role="status" style="margin:0;font-size:12.5px;color:${connectionStatus === 'error' ? 'var(--danger)' : 'var(--amber)'};">${escapeHtml(statusMessage)}</p>` : ''}
    </section>
  `;

  root.querySelector('#remThemeBtn')?.addEventListener('click', () => {
    theme = theme === 'light' ? 'dark' : 'light';
    applyTheme();
    render();
  });
  root.querySelector('#scanQrBtn')?.addEventListener('click', startQrScanner);
  root.querySelector('#closeQrBtn')?.addEventListener('click', () => {
    stopQrScanner();
    render();
  });
  root.querySelector('#pairForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const code = root.querySelector('#pairCodeInput')?.value || '';
    const deviceName = root.querySelector('#pairDeviceName')?.value || '';
    const customBackend = root.querySelector('#pairBackendUrl')?.value || '';
    pairWithCode(code, deviceName, customBackend);
  });
}

function renderPendingScreen() {
  root.innerHTML = `
    <header class="remote-header">
      <strong>SlidePilot Remote</strong>
      <button class="btn btn-sm" id="cancelPendingBtn" type="button">Cancel</button>
    </header>
    <section class="card" style="text-align:center;padding:28px 18px;display:grid;gap:12px;">
      <span class="badge badge-warning" style="margin:0 auto;">◌ Awaiting Approval</span>
      <h2 style="margin:0;font-size:19px;">Approve on Laptop</h2>
      <p style="margin:0;color:var(--muted);font-size:13px;">
        Click <strong>Approve</strong> for <strong>${escapeHtml(session.deviceName)}</strong> inside the SlidePilot Connect Smartphone dialog on your laptop.
      </p>
    </section>
  `;
  root.querySelector('#cancelPendingBtn')?.addEventListener('click', () => {
    transport?.disconnect();
    transport = null;
    session = null;
    connectionStatus = 'disconnected';
    statusMessage = '';
    render();
  });
}

function renderPreviewContent(preview, fallbackLabel) {
  if (preview?.imageDataUrl) {
    return `<img src="${escapeHtml(preview.imageDataUrl)}" alt="${escapeHtml(preview.title || fallbackLabel)}" />`;
  }
  if (preview?.title || preview?.text) {
    return `
      <div style="text-align:left;width:100%;overflow:hidden;">
        <strong style="font-size:13px;color:#f8fafc;">${escapeHtml(preview.title || fallbackLabel)}</strong>
        <p style="margin:6px 0 0;font-size:11px;color:#cbd5e1;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(preview.text || '')}</p>
      </div>
    `;
  }
  return `<span style="color:#94a3b8;font-size:13px;">${escapeHtml(fallbackLabel)}</span>`;
}

function renderControllerScreen() {
  const st = session.state || {};
  const current = st.current || 1;
  const total = Math.max(1, st.total || 1);
  const progressPct = Math.round((current / total) * 100);
  const badgeClass = connectionStatus === 'connected' ? 'badge-success' : 'badge-warning';
  const badgeText = connectionStatus === 'connected' ? '● Live' : '◌ Reconnecting';

  root.innerHTML = `
    <header class="remote-header">
      <div style="min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="badge ${badgeClass}">${badgeText}</span>
          <span id="remElapsedTimer" style="font-family:var(--font-mono);font-size:12px;font-weight:700;">⏱ ${formatDuration(st.totalElapsedSec || 0)}</span>
        </div>
        <div style="font-weight:700;font-size:14px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st.title || 'Presentation')}</div>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-icon btn-sm" id="remThemeBtn" type="button" aria-label="Toggle theme">${theme === 'light' ? '☾' : '☼'}</button>
        <button class="btn btn-sm" id="remoteDisconnectBtn" type="button">Disconnect</button>
      </div>
    </header>

    ${statusMessage ? `<div class="card" style="padding:8px 12px;font-size:12px;color:var(--amber);">${escapeHtml(statusMessage)}</div>` : ''}

    <div class="remote-landscape-grid">
      <div style="display:grid;gap:12px;">
        <!-- Swipeable Current + Next Slide Preview -->
        <section class="remote-preview-card" id="remSwipeStage">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">Slide ${current} / ${total}</strong>
            <span style="font-size:11px;color:var(--muted);">Swipe left/right to navigate</span>
          </div>
          <div class="remote-preview-stage">
            ${renderPreviewContent(st.currentPreview, st.title || `Slide ${current}`)}
          </div>
          <div class="remote-progress-track"><div class="remote-progress-fill" style="width:${progressPct}%"></div></div>
          ${st.nextPreview ? `
            <div class="remote-next-strip">
              <div class="remote-next-thumb">${renderPreviewContent(st.nextPreview, 'Next')}</div>
              <div style="min-width:0;">
                <small style="color:var(--muted);font-size:10px;display:block;">NEXT SLIDE (#${st.nextPreview.slideNumber})</small>
                <strong style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st.nextPreview.title || 'Next slide')}</strong>
              </div>
            </div>
          ` : ''}
        </section>

        <!-- Primary Navigation -->
        <div class="remote-nav-grid">
          <button class="btn remote-big-btn" id="remFirst" type="button" aria-label="First slide">|←</button>
          <button class="btn remote-big-btn" id="remPrev" type="button">← Prev</button>
          <button class="btn btn-primary remote-big-btn" id="remNext" type="button">Next →</button>
          <button class="btn remote-big-btn" id="remLast" type="button" aria-label="Last slide">→|</button>
        </div>

        <form id="remGotoForm" style="display:flex;gap:8px;">
          <input class="input" id="remGotoNum" type="number" min="1" max="${total}" placeholder="Jump to slide (1–${total})" aria-label="Jump to slide number" />
          <button class="btn" type="submit">Go</button>
        </form>
      </div>

      <div style="display:grid;gap:12px;">
        <!-- Speaker Notes -->
        <section class="card" style="padding:12px;display:grid;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:12px;letter-spacing:0.05em;color:var(--muted);">SPEAKER NOTES</strong>
            <button class="btn btn-sm" id="remToggleNotesBtn" type="button">${showNotes ? 'Hide' : 'Show'}</button>
          </div>
          ${showNotes ? `<div class="remote-notes-box">${escapeHtml(st.notes?.trim() || 'No speaker notes for this slide.')}</div>` : ''}
        </section>

        <!-- Pointer & Annotation Tools -->
        <section class="card" style="padding:12px;display:grid;gap:10px;">
          <div class="remote-tools-bar">
            <button class="btn btn-sm ${pointerMode === 'laser' ? 'btn-primary' : ''}" type="button" data-pad-mode="laser">🔴 Laser</button>
            <button class="btn btn-sm ${pointerMode === 'freehand' ? 'btn-primary' : ''}" type="button" data-pad-mode="freehand">✏️ Pen</button>
            <button class="btn btn-sm ${pointerMode === 'highlighter' ? 'btn-primary' : ''}" type="button" data-pad-mode="highlighter">🖍 Highlight</button>
            <button class="btn btn-sm ${pointerMode === 'eraser' ? 'btn-primary' : ''}" type="button" data-pad-mode="eraser">⌫ Eraser</button>
          </div>

          ${['freehand', 'highlighter'].includes(pointerMode) ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div style="display:flex;gap:6px;">
                ${PEN_COLORS.map(c => `<button class="color-swatch ${penColor === c ? 'active' : ''}" type="button" data-rem-color="${c}" style="background:${c};width:24px;height:24px;" aria-label="Color ${c}"></button>`).join('')}
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-sm" id="remPenUndo" type="button">Undo</button>
                <button class="btn btn-danger btn-sm" id="remPenClear" type="button">Clear</button>
              </div>
            </div>
          ` : ''}

          <div class="remote-touchpad" id="remTouchpad">
            Drag here to control <strong>${escapeHtml(pointerMode)}</strong> on the laptop &amp; projector
          </div>

          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
            <button class="btn btn-sm ${st.screenMode === 'black' ? 'btn-primary' : ''}" id="remBlackBtn" type="button">⬛ Black</button>
            <button class="btn btn-sm ${st.screenMode === 'white' ? 'btn-primary' : ''}" id="remWhiteBtn" type="button">⬜ White</button>
            <button class="btn btn-sm ${st.paused ? 'btn-primary' : ''}" id="remPauseBtn" type="button">${st.paused ? '▶ Resume' : 'Ⅱ Pause'}</button>
          </div>

          ${confirmEndPending ? `
            <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;background:rgba(244,63,94,0.12);border:1px solid rgba(244,63,94,0.35);">
              <span style="font-size:12px;">End laptop presentation?</span>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-sm" id="remCancelEnd" type="button">Cancel</button>
                <button class="btn btn-danger btn-sm" id="remConfirmEnd" type="button">End Now</button>
              </div>
            </div>
          ` : `
            <button class="btn btn-danger btn-sm" id="remEndBtn" type="button">End Presentation</button>
          `}
        </section>
      </div>
    </div>
  `;

  bindControllerEvents(st);
}

function bindControllerEvents(st) {
  root.querySelector('#remThemeBtn')?.addEventListener('click', () => {
    theme = theme === 'light' ? 'dark' : 'light';
    applyTheme();
    render();
  });
  root.querySelector('#remoteDisconnectBtn')?.addEventListener('click', () => {
    transport?.disconnect();
    transport = null;
    session = null;
    connectionStatus = 'disconnected';
    statusMessage = '';
    releaseWakeLock();
    render();
  });

  root.querySelector('#remFirst')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_GOTO', page: 1 }));
  root.querySelector('#remPrev')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_NAV', delta: -1 }));
  root.querySelector('#remNext')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_NAV', delta: 1 }));
  root.querySelector('#remLast')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_GOTO', page: 'last' }));

  root.querySelector('#remGotoForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const page = Number(root.querySelector('#remGotoNum')?.value);
    if (page >= 1) sendRemoteCommand({ type: 'SLIDEPILOT_GOTO', page });
  });

  root.querySelector('#remToggleNotesBtn')?.addEventListener('click', () => {
    showNotes = !showNotes;
    render();
  });

  // Swipe gestures on slide preview card
  const swipeStage = root.querySelector('#remSwipeStage');
  let touchStartX = null;
  let touchStartY = null;
  swipeStage?.addEventListener('touchstart', e => {
    touchStartX = e.changedTouches?.[0]?.clientX ?? null;
    touchStartY = e.changedTouches?.[0]?.clientY ?? null;
  }, { passive: true });
  swipeStage?.addEventListener('touchend', e => {
    if (touchStartX === null) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? 0) - touchStartX;
    const dy = (e.changedTouches?.[0]?.clientY ?? 0) - touchStartY;
    touchStartX = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      sendRemoteCommand({ type: 'SLIDEPILOT_NAV', delta: dx < 0 ? 1 : -1 });
    }
  }, { passive: true });

  root.querySelectorAll('[data-pad-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      pointerMode = btn.dataset.padMode;
      if (pointerMode === 'laser') {
        sendRemoteCommand({ type: 'SLIDEPILOT_PEN_TOOL', active: false });
      } else {
        sendRemoteCommand({ type: 'SLIDEPILOT_LASER', active: false, visible: false, x: 0.5, y: 0.5 });
        sendRemoteCommand({ type: 'SLIDEPILOT_PEN_TOOL', active: true, tool: pointerMode, color: penColor });
      }
      render();
    });
  });

  root.querySelectorAll('[data-rem-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      penColor = btn.dataset.remColor;
      sendRemoteCommand({ type: 'SLIDEPILOT_PEN_TOOL', active: true, tool: pointerMode, color: penColor });
      render();
    });
  });

  root.querySelector('#remPenUndo')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_PEN_STROKE', action: 'undo' }));
  root.querySelector('#remPenClear')?.addEventListener('click', () => sendRemoteCommand({ type: 'SLIDEPILOT_PEN_STROKE', action: 'clear' }));

  root.querySelector('#remBlackBtn')?.addEventListener('click', () => {
    const next = st.screenMode === 'black' ? 'normal' : 'black';
    sendRemoteCommand({ type: 'SLIDEPILOT_SCREEN_MODE', mode: next });
  });
  root.querySelector('#remWhiteBtn')?.addEventListener('click', () => {
    const next = st.screenMode === 'white' ? 'normal' : 'white';
    sendRemoteCommand({ type: 'SLIDEPILOT_SCREEN_MODE', mode: next });
  });
  root.querySelector('#remPauseBtn')?.addEventListener('click', () => {
    sendRemoteCommand({ type: 'SLIDEPILOT_PAUSE', paused: !st.paused });
  });

  root.querySelector('#remEndBtn')?.addEventListener('click', () => {
    confirmEndPending = true;
    render();
  });
  root.querySelector('#remCancelEnd')?.addEventListener('click', () => {
    confirmEndPending = false;
    render();
  });
  root.querySelector('#remConfirmEnd')?.addEventListener('click', () => {
    confirmEndPending = false;
    sendRemoteCommand({ type: 'SLIDEPILOT_END_PRESENT' });
  });

  // Real-time Touchpad for Laser / Pen / Highlighter / Eraser
  const pad = root.querySelector('#remTouchpad');
  let active = false;
  let lastSent = 0;
  const toNorm = event => {
    const rect = pad.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };

  pad?.addEventListener('pointerdown', e => {
    active = true;
    pad.setPointerCapture(e.pointerId);
    const { x, y } = toNorm(e);
    if (pointerMode === 'laser') {
      sendRemoteCommand({ type: 'SLIDEPILOT_LASER', active: true, visible: true, x, y });
    } else {
      sendRemoteCommand({ type: 'SLIDEPILOT_PEN_STROKE', action: 'down', x, y });
    }
  });
  pad?.addEventListener('pointermove', e => {
    if (!active) return;
    const now = Date.now();
    if (now - lastSent < 40) return;
    lastSent = now;
    const { x, y } = toNorm(e);
    if (pointerMode === 'laser') {
      sendRemoteCommand({ type: 'SLIDEPILOT_LASER', active: true, visible: true, x, y });
    } else {
      sendRemoteCommand({ type: 'SLIDEPILOT_PEN_STROKE', action: 'move', x, y });
    }
  });
  const endPointer = () => {
    if (!active) return;
    active = false;
    if (pointerMode === 'laser') {
      sendRemoteCommand({ type: 'SLIDEPILOT_LASER', active: false, visible: false, x: 0.5, y: 0.5 });
    } else {
      sendRemoteCommand({ type: 'SLIDEPILOT_PEN_STROKE', action: 'up' });
    }
  };
  pad?.addEventListener('pointerup', endPointer);
  pad?.addEventListener('pointercancel', endPointer);
}

function render() {
  applyTheme();
  if (!session) return renderConnectionScreen();
  if (session.status !== 'approved') return renderPendingScreen();
  return renderControllerScreen();
}

render();
