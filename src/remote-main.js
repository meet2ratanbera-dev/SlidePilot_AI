import { escapeHtml, formatDuration } from './utils/helpers.js';

const root = document.querySelector('#remoteApp');
const params = new URLSearchParams(window.location.search);

let session = null; // { sessionId, remoteToken, state, expiresAt }
let pollTimer = null;
let pointerMode = 'laser'; // 'laser' | 'spotlight'
let spotlightActive = false;
let connectionStatus = 'disconnected'; // 'disconnected' | 'connected' | 'reconnecting' | 'expired'
let statusNote = '';

function render() {
  if (!session) {
    root.innerHTML = `
      <div class="remote-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="slidepilotai-logo.svg" alt="" style="width:32px;height:32px;border-radius:9px;" />
          <strong>SlidePilot Remote v3.0</strong>
        </div>
        <span class="badge">Session Auth</span>
      </div>
      <section class="card" style="display:grid;gap:14px;">
        <h2 style="margin:0;font-size:20px;">Pair with Presenter</h2>
        <p style="margin:0;color:var(--muted);font-size:13px;">Enter the 6-digit pairing code shown in the SlidePilot Presenter Console.</p>
        <form id="pairForm" style="display:grid;gap:12px;">
          <input class="input" id="pairCodeInput" type="text" inputmode="numeric" pattern="\\d{6}" maxlength="6" placeholder="6-digit pairing code" value="${escapeHtml(params.get('code') || '')}" required aria-label="6-digit pairing code" />
          <button class="btn btn-primary" type="submit">Connect Remote →</button>
        </form>
        <p id="pairError" role="alert" style="margin:0;font-size:12px;color:var(--danger);">${escapeHtml(statusNote)}</p>
      </section>
    `;

    root.querySelector('#pairForm').addEventListener('submit', async e => {
      e.preventDefault();
      const code = root.querySelector('#pairCodeInput').value.trim();
      const errEl = root.querySelector('#pairError');
      errEl.textContent = '';
      try {
        const res = await fetch('/api/remote/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pairingCode: code }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Invalid or expired pairing code.');
        session = data;
        connectionStatus = 'connected';
        statusNote = '';
        startStateSync();
        render();
      } catch (err) {
        errEl.textContent = err.message || 'Could not pair with presenter.';
      }
    });
    return;
  }

  const st = session.state || {};
  const badgeClass =
    connectionStatus === 'connected'
      ? 'badge-success'
      : connectionStatus === 'reconnecting'
        ? 'badge-warning'
        : 'badge-danger';
  const badgeText =
    connectionStatus === 'connected'
      ? '● Connected'
      : connectionStatus === 'reconnecting'
        ? '◌ Reconnecting…'
        : '✕ Session Expired';

  root.innerHTML = `
    <div class="remote-header">
      <div style="min-width:0;">
        <span class="badge ${badgeClass}">${badgeText}</span>
        <div style="font-weight:700;font-size:15px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st.title || 'Presentation')}</div>
      </div>
      <button class="btn btn-sm" id="remoteDisconnectBtn" type="button">Disconnect</button>
    </div>

    ${statusNote ? `<div class="card" style="padding:10px 12px;font-size:12px;color:var(--amber);">${escapeHtml(statusNote)}</div>` : ''}

    <section class="card" style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <small style="color:var(--muted);font-size:11px;">SLIDE</small>
        <div style="font-size:24px;font-weight:800;">${st.current || 1} / ${st.total || 1}</div>
      </div>
      <div style="text-align:right;">
        <small style="color:var(--muted);font-size:11px;">TIMER</small>
        <div style="font-size:22px;font-family:var(--font-mono);font-weight:700;">${formatDuration(st.totalElapsedSec || 0)}</div>
      </div>
    </section>

    <div class="remote-nav-grid">
      <button class="btn remote-big-btn" id="remPrev" type="button">← Previous</button>
      <button class="btn btn-primary remote-big-btn" id="remNext" type="button">Next →</button>
    </div>

    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
      <button class="btn" id="remZoomOut" type="button">Zoom −</button>
      <button class="btn" id="remZoomReset" type="button">Reset</button>
      <button class="btn" id="remZoomIn" type="button">Zoom ＋</button>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <button class="btn ${st.paused ? 'btn-primary' : ''}" id="remPause" type="button">
        ${st.paused ? '▶ Resume' : 'Ⅱ Pause'}
      </button>
      <button class="btn ${spotlightActive ? 'btn-primary' : ''}" id="remSpotlightToggle" type="button">
        🔦 ${spotlightActive ? 'Spotlight On' : 'Spotlight'}
      </button>
    </div>

    <div style="display:flex;gap:8px;align-items:center;">
      <button class="btn btn-sm ${pointerMode === 'laser' ? 'btn-primary' : ''}" id="remModeLaser" type="button">Laser Pad</button>
      <button class="btn btn-sm ${pointerMode === 'spotlight' ? 'btn-primary' : ''}" id="remModeSpotlight" type="button">Spotlight Pad</button>
    </div>

    <div class="remote-touchpad" id="remLaserPad">
      Drag here to move ${pointerMode === 'spotlight' ? 'Spotlight' : 'Laser Pointer'}
    </div>

    <form id="remGotoForm" style="display:flex;gap:8px;">
      <input class="input" id="remGotoNum" type="number" min="1" max="${st.total || 999}" placeholder="Jump to slide #" aria-label="Jump to slide number" />
      <button class="btn" type="submit">Go</button>
    </form>
  `;

  root.querySelector('#remoteDisconnectBtn').addEventListener('click', () => {
    clearInterval(pollTimer);
    session = null;
    connectionStatus = 'disconnected';
    statusNote = '';
    render();
  });
  root.querySelector('#remPrev').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: -1 }));
  root.querySelector('#remNext').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: 1 }));
  root.querySelector('#remZoomOut').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM', value: 0.8 }));
  root.querySelector('#remZoomReset').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM_RESET' }));
  root.querySelector('#remZoomIn').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM', value: 1.25 }));
  root.querySelector('#remPause').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_PAUSE', paused: !st.paused }));
  root.querySelector('#remSpotlightToggle').addEventListener('click', () => {
    spotlightActive = !spotlightActive;
    pointerMode = spotlightActive ? 'spotlight' : 'laser';
    sendCommand({ type: 'SLIDEPILOT_SPOTLIGHT', active: spotlightActive, x: 0.5, y: 0.5 });
    render();
  });
  root.querySelector('#remModeLaser').addEventListener('click', () => {
    pointerMode = 'laser';
    render();
  });
  root.querySelector('#remModeSpotlight').addEventListener('click', () => {
    pointerMode = 'spotlight';
    if (!spotlightActive) {
      spotlightActive = true;
      sendCommand({ type: 'SLIDEPILOT_SPOTLIGHT', active: true, x: 0.5, y: 0.5 });
    }
    render();
  });

  root.querySelector('#remGotoForm').addEventListener('submit', e => {
    e.preventDefault();
    const page = Number(root.querySelector('#remGotoNum').value);
    if (page > 0) sendCommand({ type: 'SLIDEPILOT_GOTO', page });
  });

  const pad = root.querySelector('#remLaserPad');
  let active = false;
  let lastSent = 0;
  const sendPointerPos = (event, visible) => {
    const now = Date.now();
    if (visible && now - lastSent < 45) return;
    lastSent = now;
    const rect = pad.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    if (pointerMode === 'spotlight') {
      spotlightActive = true;
      sendCommand({ type: 'SLIDEPILOT_SPOTLIGHT', active: true, x, y });
    } else {
      sendCommand({ type: 'SLIDEPILOT_LASER', active: visible, visible, x, y });
    }
  };
  pad.addEventListener('pointerdown', e => { active = true; pad.setPointerCapture(e.pointerId); sendPointerPos(e, true); });
  pad.addEventListener('pointermove', e => { if (active) sendPointerPos(e, true); });
  const endLaser = e => {
    if (active) {
      active = false;
      if (pointerMode === 'laser') sendPointerPos(e, false);
    }
  };
  pad.addEventListener('pointerup', endLaser);
  pad.addEventListener('pointercancel', endLaser);
}

async function sendCommand(command) {
  if (!session) return;
  try {
    const res = await fetch('/api/remote/command', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.remoteToken}`,
      },
      body: JSON.stringify({ sessionId: session.sessionId, command }),
    });
    if (res.status === 401) {
      handleSessionExpired();
    } else if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      statusNote = err.error || 'Command rejected.';
      render();
    }
  } catch {
    connectionStatus = 'reconnecting';
    statusNote = 'Connection lost. Attempting to reconnect…';
    render();
  }
}

function handleSessionExpired() {
  clearInterval(pollTimer);
  session = null;
  connectionStatus = 'expired';
  statusNote = 'Remote session expired or ended. Enter a new 6-digit pairing code to reconnect.';
  render();
}

function startStateSync() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (!session) return;
    try {
      const res = await fetch(`/api/remote/state?sessionId=${encodeURIComponent(session.sessionId)}`, {
        headers: { Authorization: `Bearer ${session.remoteToken}` },
      });
      if (res.status === 401) {
        handleSessionExpired();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (data.state) {
        session.state = data.state;
        connectionStatus = 'connected';
        statusNote = '';
        render();
      }
    } catch {
      connectionStatus = 'reconnecting';
      statusNote = 'Network interrupted — retrying sync…';
      render();
    }
  }, 2000);
}

render();
