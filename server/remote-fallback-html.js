/**
 * Self-contained Smartphone Remote Controller HTML fallback.
 * Served when `server/index.js` is deployed standalone without a prebuilt `dist/` directory.
 */
export function getFallbackRemoteHtml() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0B1020" />
    <title>SlidePilot AI — Smartphone Remote</title>
    <link rel="icon" type="image/svg+xml" href="/slidepilotai-logo.svg" />
    <style>
      :root {
        --bg: #070b18; --surface: #11182c; --surface-2: #18223d; --border: rgba(148,163,184,0.22);
        --text: #f8fafc; --muted: #94a3b8; --accent: #7c83ff; --success: #22c55e; --amber: #f59e0b; --danger: #f43f5e;
      }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); }
      .shell { max-width: 560px; margin: 0 auto; padding: 14px; display: grid; gap: 12px; min-height: 100dvh; align-content: start; }
      .card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 14px; display: grid; gap: 12px; }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(124,131,255,0.16); color: #c7d2fe; }
      .badge.ok { background: rgba(34,197,94,0.16); color: #86efac; }
      .badge.warn { background: rgba(245,158,11,0.16); color: #fcd34d; }
      .input { width: 100%; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); font-size: 16px; }
      .code-input { font-family: ui-monospace, monospace; font-size: 28px; font-weight: 800; letter-spacing: 0.24em; text-align: center; }
      .btn { border: 1px solid var(--border); background: var(--surface-2); color: var(--text); padding: 11px 14px; border-radius: 12px; font-weight: 600; font-size: 14px; cursor: pointer; touch-action: manipulation; }
      .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
      .btn-danger { background: rgba(244,63,94,0.18); border-color: rgba(244,63,94,0.45); color: #fda4af; }
      .nav-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
      .nav-grid .btn { min-height: 54px; font-size: 15px; }
      .preview { background: #040711; border: 1px solid var(--border); border-radius: 12px; aspect-ratio: 16/9; display: grid; place-items: center; overflow: hidden; padding: 10px; text-align: center; }
      .preview img { width: 100%; height: 100%; object-fit: contain; }
      .notes { background: var(--surface-2); border-radius: 10px; padding: 10px 12px; font-size: 13px; line-height: 1.5; max-height: 160px; overflow: auto; white-space: pre-wrap; color: #e2e8f0; }
      .touchpad { background: rgba(124,131,255,0.08); border: 1px dashed rgba(124,131,255,0.45); border-radius: 14px; min-height: 120px; display: grid; place-items: center; font-size: 13px; color: var(--muted); touch-action: none; user-select: none; padding: 12px; text-align: center; }
    </style>
  </head>
  <body>
    <main class="shell" id="remoteApp"></main>
    <script>
      (function () {
        const root = document.getElementById('remoteApp');
        const params = new URLSearchParams(window.location.search);
        let backendOrigin = window.location.origin;
        try {
          const p = params.get('backend');
          if (p) backendOrigin = new URL(p).origin;
        } catch {}

        let session = null;
        let ws = null;
        let pollTimer = null;
        let reconnectTimer = null;
        let statusMessage = '';
        let statusType = 'warn';
        let pointerMode = 'laser';
        let cmdSeq = 0;
        let pollInFlight = false;

        function esc(s) {
          return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        }
        function fmtTime(sec) {
          const s = Math.max(0, Math.floor(Number(sec) || 0));
          return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
        }
        function wsUrl() {
          const u = new URL(backendOrigin);
          u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
          u.pathname = '/ws/remote';
          u.search = '';
          return u.toString();
        }
        function cleanup() {
          clearInterval(pollTimer);
          clearTimeout(reconnectTimer);
          try { ws && ws.close(1000); } catch {}
          ws = null;
        }
        function startPolling() {
          clearInterval(pollTimer);
          pollTimer = setInterval(async () => {
            if (!session || (ws && ws.readyState === 1) || pollInFlight) return;
            pollInFlight = true;
            try {
              const res = await fetch(backendOrigin + '/api/remote/state?sessionId=' + encodeURIComponent(session.sessionId), {
                headers: { Authorization: 'Bearer ' + session.remoteToken }
              });
              if (res.status === 401) {
                cleanup(); session = null; statusType = 'err'; statusMessage = 'Session expired or disconnected by presenter.'; render(); return;
              }
              if (!res.ok) return;
              const data = await res.json();
              if (data.status === 'approved' && data.state) {
                const wasApproved = session.status === 'approved';
                session.status = 'approved';
                session.state = Object.assign({}, session.state, data.state);
                if (!wasApproved) render();
                else updateLiveFields();
              }
            } catch {} finally { pollInFlight = false; }
          }, 1800);
        }
        function connectWs() {
          if (!session) return;
          clearTimeout(reconnectTimer);
          try { ws = new WebSocket(wsUrl()); } catch { startPolling(); return; }
          ws.onopen = () => {
            ws.send(JSON.stringify({ type: 'AUTH', role: 'remote', sessionId: session.sessionId, token: session.remoteToken }));
          };
          ws.onmessage = e => {
            try {
              const msg = JSON.parse(e.data);
              if (msg.type === 'AUTH_OK' && msg.deviceStatus === 'approved') {
                session.status = 'approved';
                session.state = Object.assign({}, session.state, msg.state || {});
                render();
              } else if (msg.type === 'PAIR_APPROVED') {
                session.status = 'approved';
                session.state = Object.assign({}, session.state, msg.state || {});
                render();
              } else if (msg.type === 'PAIR_REJECTED' || msg.type === 'DEVICE_DISCONNECTED' || msg.type === 'SESSION_ENDED' || msg.type === 'AUTH_ERROR') {
                cleanup(); session = null; statusType = 'err'; statusMessage = msg.error || 'Disconnected from presentation.'; render();
              } else if (msg.type === 'SLIDE_CHANGED' && msg.state) {
                const prev = session.state || {};
                const slideChanged = prev.current !== msg.state.current || prev.total !== msg.state.total || prev.notes !== msg.state.notes || prev.paused !== msg.state.paused || prev.screenMode !== msg.state.screenMode || msg.state.currentPreview !== undefined;
                session.state = Object.assign({}, prev, msg.state);
                if (session.status === 'approved') {
                  if (slideChanged) render();
                  else updateLiveFields();
                }
              }
            } catch {}
          };
          ws.onclose = ev => {
            if (!session) return;
            if (ev.code === 4001 || ev.code === 4002 || ev.code === 4003) {
              cleanup(); session = null; statusType = 'err'; statusMessage = ev.reason || 'Remote session closed.'; render(); return;
            }
            reconnectTimer = setTimeout(connectWs, 1500);
          };
        }
        async function sendCommand(command) {
          if (!session || session.status !== 'approved') return;
          const commandId = Date.now() + '-' + (++cmdSeq);
          if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'COMMAND', commandId, command }));
            return;
          }
          try {
            await fetch(backendOrigin + '/api/remote/command', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.remoteToken },
              body: JSON.stringify({ sessionId: session.sessionId, commandId, command })
            });
          } catch {}
        }
        async function pair(code, name) {
          const clean = String(code || '').replace(/\\s+/g, '').trim();
          if (!/^\\d{6}$/.test(clean)) { statusType = 'err'; statusMessage = 'Enter the 6-digit pairing code shown on the laptop.'; render(); return; }
          statusType = 'warn'; statusMessage = 'Connecting…'; render();
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 25000);
            const res = await fetch(backendOrigin + '/api/remote/pair', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pairingCode: clean, deviceName: name || 'Smartphone' }),
              signal: ctrl.signal
            });
            clearTimeout(timer);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Pairing failed.');
            session = data;
            statusMessage = '';
            connectWs();
            startPolling();
            render();
          } catch (err) {
            statusType = 'err';
            statusMessage = err.name === 'AbortError' ? 'Connection timed out. Check Wi-Fi or backend URL.' : (err.message || 'Could not reach backend.');
            render();
          }
        }
        function updateLiveFields() {
          const el = document.getElementById('remTimer');
          if (el && session && session.state) el.textContent = fmtTime(session.state.totalElapsedSec || 0);
        }
        function render() {
          if (!session) {
            root.innerHTML = '<section class="card"><div class="row"><strong style="font-size:17px;">SlidePilot AI Remote</strong><span class="badge">Remote</span></div><p style="margin:0;color:var(--muted);font-size:13px;">Enter the 6-digit pairing code shown on your laptop.</p><form id="pf" style="display:grid;gap:10px;"><input class="input code-input" id="pc" inputmode="numeric" maxlength="7" placeholder="482 916" required /><input class="input" id="dn" maxlength="50" value="Smartphone" placeholder="Device name" /><button class="btn btn-primary" type="submit" style="min-height:48px;">Connect →</button></form>' + (statusMessage ? '<p style="margin:0;font-size:13px;color:' + (statusType === 'err' ? '#fda4af' : '#fcd34d') + ';">' + esc(statusMessage) + '</p>' : '') + '</section>';
            document.getElementById('pf').onsubmit = e => {
              e.preventDefault();
              pair(document.getElementById('pc').value, document.getElementById('dn').value);
            };
            return;
          }
          if (session.status !== 'approved') {
            root.innerHTML = '<section class="card" style="text-align:center;"><span class="badge warn" style="margin:0 auto;">◌ Awaiting Approval</span><h2 style="margin:4px 0;">Approve on Laptop</h2><p style="margin:0;color:var(--muted);font-size:13px;">Click <strong>Approve</strong> for <strong>' + esc(session.deviceName) + '</strong> on your laptop.</p><button class="btn" id="cp">Cancel</button></section>';
            document.getElementById('cp').onclick = () => { cleanup(); session = null; render(); };
            return;
          }
          const st = session.state || {};
          const cur = st.current || 1;
          const tot = Math.max(1, st.total || 1);
          const p = st.currentPreview;
          const previewHtml = p && p.imageDataUrl
            ? '<img src="' + esc(p.imageDataUrl) + '" alt="Slide preview" />'
            : '<div><strong>' + esc((p && p.title) || st.title || ('Slide ' + cur)) + '</strong><p style="margin:6px 0 0;font-size:12px;color:var(--muted);">' + esc((p && p.text) || '') + '</p></div>';
          root.innerHTML =
            '<div class="card"><div class="row"><span class="badge ok">● Live</span><strong id="remTimer">' + fmtTime(st.totalElapsedSec || 0) + '</strong><button class="btn" id="dc" style="padding:6px 10px;font-size:12px;">Disconnect</button></div><div style="font-weight:700;font-size:14px;">' + esc(st.title || 'Presentation') + ' — Slide ' + cur + ' / ' + tot + '</div><div class="preview">' + previewHtml + '</div><div class="nav-grid"><button class="btn" id="b1">|←</button><button class="btn" id="bp">← Prev</button><button class="btn btn-primary" id="bn">Next →</button><button class="btn" id="bl">→|</button></div></div>' +
            '<div class="card"><strong style="font-size:12px;color:var(--muted);">SPEAKER NOTES</strong><div class="notes">' + esc((st.notes || '').trim() || 'No speaker notes for this slide.') + '</div></div>' +
            '<div class="card"><div class="touchpad" id="pad">Drag here to control laser pointer on laptop</div><div class="row"><button class="btn" id="bk" style="flex:1;">Black</button><button class="btn" id="wh" style="flex:1;">White</button><button class="btn" id="ps" style="flex:1;">' + (st.paused ? 'Resume' : 'Pause') + '</button></div><button class="btn btn-danger" id="ed">End Presentation</button></div>';
          document.getElementById('dc').onclick = () => { cleanup(); session = null; render(); };
          document.getElementById('b1').onclick = () => sendCommand({ type: 'SLIDEPILOT_GOTO', page: 1 });
          document.getElementById('bp').onclick = () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: -1 });
          document.getElementById('bn').onclick = () => sendCommand({ type: 'SLIDEPILOT_NAV', delta: 1 });
          document.getElementById('bl').onclick = () => sendCommand({ type: 'SLIDEPILOT_GOTO', page: 'last' });
          document.getElementById('bk').onclick = () => sendCommand({ type: 'SLIDEPILOT_SCREEN_MODE', mode: st.screenMode === 'black' ? 'normal' : 'black' });
          document.getElementById('wh').onclick = () => sendCommand({ type: 'SLIDEPILOT_SCREEN_MODE', mode: st.screenMode === 'white' ? 'normal' : 'white' });
          document.getElementById('ps').onclick = () => sendCommand({ type: 'SLIDEPILOT_PAUSE', paused: !st.paused });
          document.getElementById('ed').onclick = () => sendCommand({ type: 'SLIDEPILOT_END_PRESENT' });
          const pad = document.getElementById('pad');
          let active = false, last = 0;
          const norm = e => {
            const r = pad.getBoundingClientRect();
            return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
          };
          pad.onpointerdown = e => { active = true; pad.setPointerCapture(e.pointerId); const pt = norm(e); sendCommand({ type: 'SLIDEPILOT_LASER', active: true, visible: true, x: pt.x, y: pt.y }); };
          pad.onpointermove = e => { if (!active) return; const now = Date.now(); if (now - last < 45) return; last = now; const pt = norm(e); sendCommand({ type: 'SLIDEPILOT_LASER', active: true, visible: true, x: pt.x, y: pt.y }); };
          const endP = () => { if (!active) return; active = false; sendCommand({ type: 'SLIDEPILOT_LASER', active: false, visible: false, x: 0.5, y: 0.5 }); };
          pad.onpointerup = endP; pad.onpointercancel = endP;
        }
        render();
      })();
    </script>
  </body>
</html>`;
}
