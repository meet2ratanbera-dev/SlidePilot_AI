import { escapeHtml, formatDuration } from './utils/helpers.js';

const root = document.querySelector('#remoteApp');
const params = new URLSearchParams(window.location.search);

let session = null; // { sessionId, remoteToken, state }
let pollTimer = null;

function render() {
  if (!session) {
    root.innerHTML = `
      <div class="remote-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="slidepilotai-logo.svg" alt="" style="width:32px;height:32px;border-radius:9px;" />
          <strong>SlidePilot Remote</strong>
        </div>
        <span class="badge">Session Auth</span>
      </div>
      <section class="card" style="display:grid;gap:14px;">
        <h2 style="margin:0;font-size:20px;">Pair with Presenter</h2>
        <p style="margin:0;color:var(--muted);font-size:13px;">Enter the 6-digit pairing code shown in the SlidePilot Presenter Console.</p>
        <form id="pairForm" style="display:grid;gap:12px;">
          <input class="input" id="pairCodeInput" type="text" inputmode="numeric" maxlength="6" placeholder="6-digit pairing code" value="${escapeHtml(params.get('code') || '')}" required />
          <button class="btn btn-primary" type="submit">Connect Remote →</button>
        </form>
        <p id="pairError" style="margin:0;font-size:12px;color:var(--danger);"></p>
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
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Pairing failed');
        session = data;
        startStateSync();
        render();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
    return;
  }

  const st = session.state || {};
  root.innerHTML = `
    <div class="remote-header">
      <div style="min-width:0;">
        <span class="badge badge-success">● Connected</span>
        <div style="font-weight:700;font-size:15px;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st.title || 'Presentation')}</div>
      </div>
      <button class="btn btn-sm" id="remoteDisconnectBtn" type="button">Disconnect</button>
    </div>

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

    <button class="btn ${st.paused ? 'btn-primary' : ''}" id="remPause" type="button">
      ${st.paused ? '▶ Resume Presentation' : 'Ⅱ Pause Presentation'}
    </button>

    <div class="remote-touchpad" id="remLaserPad">
      Drag here for live Laser Pointer
    </div>

    <form id="remGotoForm" style="display:flex;gap:8px;">
      <input class="input" id="remGotoNum" type="number" min="1" max="${st.total || 999}" placeholder="Jump to slide #" />
      <button class="btn" type="submit">Go</button>
    </form>
  `;

  root.querySelector('#remoteDisconnectBtn').addEventListener('click', () => {
    clearInterval(pollTimer);
    session = null;
    render();
  });
  root.querySelector('#remPrev').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: -1 }));
  root.querySelector('#remNext').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: 1 }));
  root.querySelector('#remZoomOut').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM', value: 0.8 }));
  root.querySelector('#remZoomReset').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM_RESET' }));
  root.querySelector('#remZoomIn').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_ZOOM', value: 1.25 }));
  root.querySelector('#remPause').addEventListener('click', () => sendCommand({ type: 'SLIDEPILOT_PAUSE', paused: !st.paused }));

  root.querySelector('#remGotoForm').addEventListener('submit', e => {
    e.preventDefault();
    const page = Number(root.querySelector('#remGotoNum').value);
    if (page > 0) sendCommand({ type: 'SLIDEPILOT_GOTO', page });
  });

  const pad = root.querySelector('#remLaserPad');
  let active = false;
  let lastSent = 0;
  const sendLaserPos = (event, visible) => {
    const now = Date.now();
    if (visible && now - lastSent < 45) return;
    lastSent = now;
    const rect = pad.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    sendCommand({ type: 'SLIDEPILOT_LASER', active: visible, visible, x, y });
  };
  pad.addEventListener('pointerdown', e => { active = true; pad.setPointerCapture(e.pointerId); sendLaserPos(e, true); });
  pad.addEventListener('pointermove', e => { if (active) sendLaserPos(e, true); });
  const endLaser = e => { if (active) { active = false; sendLaserPos(e, false); } };
  pad.addEventListener('pointerup', endLaser);
  pad.addEventListener('pointercancel', endLaser);
}

async function sendCommand(command) {
  if (!session) return;
  try {
    await fetch('/api/remote/command', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.remoteToken}`,
      },
      body: JSON.stringify({ sessionId: session.sessionId, command }),
    });
  } catch {
    // Ignore transient network drops
  }
}

function startStateSync() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (!session) return;
    try {
      const res = await fetch(`/api/remote/state?sessionId=${encodeURIComponent(session.sessionId)}`, {
        headers: { Authorization: `Bearer ${session.remoteToken}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.state) {
        session.state = data.state;
        render();
      }
    } catch {}
  }, 2000);
}

render();
