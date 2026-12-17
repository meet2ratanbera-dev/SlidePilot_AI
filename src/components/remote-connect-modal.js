import QRCode from 'qrcode';
import { escapeHtml, formatRelativeDate } from '../utils/helpers.js';

function formatCodeDisplay(code) {
  const clean = String(code || '').replace(/\s+/g, '');
  if (clean.length === 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  return clean || '— — —';
}

export function createRemoteConnectModal({
  networkInfo,
  initialSession = null,
  initialMode = 'local',
  initialInternetOrigin = '',
  backendError = '',
  onRegenerateCode,
  onApproveDevice,
  onDisconnectDevice,
  onDisconnectAll,
  onToggleRemote,
  onEndSession,
  onModeChange,
  onClose,
}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  let state = {
    networkInfo: networkInfo || {},
    selectedLanIp: networkInfo?.primaryLanIp || networkInfo?.lanIps?.[0] || '',
    pairingCode: initialSession?.pairingCode || '',
    pairingExpiresAt: initialSession?.pairingExpiresAt || null,
    remoteEnabled: Boolean(initialSession && initialSession.remoteEnabled !== false),
    devices: [],
    transportMode: initialSession ? 'connecting' : (backendError ? 'offline' : 'connecting'),
    connectionMode: initialMode,
    internetOrigin: (initialInternetOrigin || networkInfo?.publicRemoteUrl || '').replace(/\/+$/, ''),
    backendError: backendError || '',
    qrSvg: '',
  };

  let countdownTimer = null;

  function resolveTargetUrl() {
    if (state.connectionMode === 'internet' && state.internetOrigin) {
      const cleanBackend = state.internetOrigin.replace(/\/+$/, '');
      if (window.location.protocol === 'https:' && cleanBackend !== window.location.origin) {
        return `${window.location.origin}/remote?backend=${encodeURIComponent(cleanBackend)}`;
      }
      return `${cleanBackend}/remote`;
    }
    const lanIp = state.selectedLanIp || state.networkInfo?.primaryLanIp;
    const port = window.location.port || (window.location.protocol === 'https:' ? '443' : '5173');
    if (lanIp) {
      return `${window.location.protocol}//${lanIp}:${port}/remote`;
    }
    return `${window.location.origin}/remote`;
  }

  async function refreshQrSvg() {
    const url = resolveTargetUrl();
    try {
      state.qrSvg = await QRCode.toString(url, {
        type: 'svg',
        margin: 1,
        width: 176,
        color: { dark: '#0B1020', light: '#FFFFFF' },
      });
    } catch {
      state.qrSvg = '';
    }
  }

  function remainingCodeText() {
    if (!state.pairingCode) {
      if (state.transportMode === 'connecting' || state.transportMode === 'waking') {
        return state.transportMode === 'waking'
          ? 'Waking online backend… (free servers take up to ~30s)'
          : 'Generating pairing code…';
      }
      return state.backendError
        ? 'Backend server required to generate a pairing code'
        : 'Code used or expired — generate a new code';
    }
    if (!state.pairingExpiresAt) return 'Code used or expired — generate a new code';
    const sec = Math.max(0, Math.floor((state.pairingExpiresAt - Date.now()) / 1000));
    if (sec <= 0) return 'Code expired — generate a new code';
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `Expires in ${m}:${s} (single-use)`;
  }

  async function render() {
    await refreshQrSvg();
    const targetUrl = resolveTargetUrl();
    const pendingDevices = state.devices.filter(d => d.status === 'pending');
    const approvedDevices = state.devices.filter(d => d.status === 'approved');
    const lanIps = Array.isArray(state.networkInfo?.lanIps) ? state.networkInfo.lanIps : [];
    const hasLanIp = Boolean(state.selectedLanIp || state.networkInfo?.primaryLanIp);
    const hasSession = Boolean(state.pairingCode || state.transportMode === 'websocket');
    const statusBadgeClass = state.transportMode === 'websocket'
      ? 'badge-success'
      : state.transportMode === 'offline'
        ? 'badge-danger'
        : 'badge-warning';
    const statusBadgeText = state.transportMode === 'websocket'
      ? '● Live WS'
      : state.transportMode === 'offline'
        ? '● Backend Offline'
        : state.transportMode === 'waking'
          ? '◌ Waking Backend…'
          : state.transportMode === 'connecting'
            ? '◌ Connecting…'
            : '◌ Syncing';

    backdrop.innerHTML = `
      <div class="modal-dialog" style="max-width:640px;max-height:90vh;overflow:auto;">
        <div class="modal-header">
          <div>
            <span class="badge badge-accent">SMARTPHONE REMOTE CONTROL</span>
            <h3 style="margin:6px 0 0;">Connect Smartphone</h3>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="badge ${statusBadgeClass}">
              ${statusBadgeText}
            </span>
            <button class="btn btn-ghost btn-icon" type="button" data-close aria-label="Close">×</button>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border);margin-bottom:14px;flex-wrap:wrap;">
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn btn-sm ${state.connectionMode === 'local' ? 'btn-primary' : ''}" type="button" data-net-mode="local">Local Wi-Fi Mode</button>
            <button class="btn btn-sm ${state.connectionMode === 'internet' ? 'btn-primary' : ''}" type="button" data-net-mode="internet">Internet Mode (HTTPS)</button>
          </div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="remoteEnabledToggle" ${state.remoteEnabled ? 'checked' : ''} ${hasSession ? '' : 'disabled'} />
            <span>Remote Enabled</span>
          </label>
        </div>

        ${state.backendError ? `
          <div style="font-size:12px;color:var(--text-secondary);padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);margin-bottom:14px;line-height:1.5;">
            <strong style="color:var(--amber);">Backend Connection Issue:</strong>
            ${escapeHtml(state.backendError)}
            <div style="margin-top:4px;opacity:0.9;">
              Run <code>npm run dev</code> locally for <strong>Local Wi-Fi Mode</strong>, or host <code>server/index.js</code> (Render, Railway, Fly.io) and enter its <code>https://...</code> URL below for <strong>Internet Mode</strong>.
            </div>
          </div>
        ` : ''}

        ${state.connectionMode === 'internet' ? `
          <div style="margin-bottom:14px;display:grid;gap:6px;">
            <label style="font-size:12px;color:var(--muted);">Online Backend URL (HTTPS required for Internet Mode)</label>
            <div style="display:flex;gap:8px;">
              <input class="input" id="internetBackendInput" type="url" placeholder="https://your-slidepilot-api.example.com" value="${escapeHtml(state.internetOrigin)}" />
              <button class="btn btn-sm btn-primary" id="applyInternetBtn" type="button">Apply</button>
            </div>
          </div>
        ` : ''}

        <div style="display:grid;grid-template-columns:190px 1fr;gap:16px;align-items:center;margin-bottom:14px;">
          <div style="background:#ffffff;padding:8px;border-radius:14px;display:grid;place-items:center;min-height:190px;">
            ${state.qrSvg || '<span style="color:#111;font-size:12px;">QR unavailable</span>'}
          </div>
          <div style="display:grid;gap:10px;">
            <div>
              <small style="color:var(--muted);font-size:11px;letter-spacing:0.06em;">CONNECTION CODE</small>
              <div style="font-family:var(--font-mono);font-size:32px;font-weight:800;letter-spacing:0.16em;margin-top:2px;">
                ${escapeHtml(formatCodeDisplay(state.pairingCode))}
              </div>
              <small id="codeCountdownText" style="color:var(--muted);">${escapeHtml(remainingCodeText())}</small>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="regenCodeBtn" type="button" ${hasSession ? '' : 'disabled'}>↻ Generate New Code</button>
              <button class="btn btn-sm" id="copyRemoteUrlBtn" type="button">Copy Phone URL</button>
            </div>
            <div>
              <small style="color:var(--muted);">Scan QR code or visit on your smartphone:</small>
              <input class="input" type="text" readonly value="${escapeHtml(targetUrl)}" style="margin-top:4px;font-size:12px;" />
            </div>
          </div>
        </div>

        ${state.connectionMode === 'local' ? `
          <div style="font-size:11.5px;color:var(--text-secondary);padding:10px 12px;border-radius:10px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.24);margin-bottom:14px;display:grid;gap:8px;">
            <div>
              ${hasLanIp
                ? `<strong>Local Wi-Fi Notice:</strong> Ensure your phone and laptop are on the same private Wi-Fi. Guest Wi-Fi isolation or Windows Firewall may block port <code>${escapeHtml(window.location.port || '5173')}</code>. Local HTTP is unencrypted — use trusted private networks only.`
                : `<strong>No Private LAN IP Detected:</strong> Connect to Wi-Fi or Ethernet so your laptop receives a local network address (e.g. <code>192.168.x.x</code>).`}
            </div>
            ${lanIps.length > 1 ? `
              <label style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span>Network adapter IP:</span>
                <select class="select" id="lanIpSelect" style="width:auto;padding:4px 8px;font-size:12px;">
                  ${lanIps.map(ip => `<option value="${escapeHtml(ip)}" ${ip === (state.selectedLanIp || state.networkInfo?.primaryLanIp) ? 'selected' : ''}>${escapeHtml(ip)}</option>`).join('')}
                </select>
              </label>
            ` : ''}
          </div>
        ` : ''}

        ${pendingDevices.length ? `
          <section style="margin-bottom:14px;display:grid;gap:8px;">
            <strong style="font-size:12px;color:var(--amber);">PAIRING REQUESTS (${pendingDevices.length})</strong>
            ${pendingDevices.map(dev => `
              <div class="deck-row" style="padding:10px 12px;border-color:rgba(245,158,11,0.45);">
                <div class="deck-info">
                  <strong>${escapeHtml(dev.deviceName)}</strong>
                  <div class="deck-meta"><span>Wants to control this presentation</span></div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-primary btn-sm" type="button" data-approve="${escapeHtml(dev.deviceId)}">Approve</button>
                  <button class="btn btn-danger btn-sm" type="button" data-reject="${escapeHtml(dev.deviceId)}">Reject</button>
                </div>
              </div>
            `).join('')}
          </section>
        ` : ''}

        <section style="display:grid;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:12px;color:var(--muted);">CONNECTED DEVICES (${approvedDevices.length})</strong>
            ${approvedDevices.length ? `<button class="btn btn-sm" id="disconnectAllBtn" type="button">Disconnect All</button>` : ''}
          </div>
          ${approvedDevices.length ? approvedDevices.map(dev => `
            <div class="deck-row" style="padding:9px 12px;">
              <span class="badge ${dev.connected ? 'badge-success' : 'badge-warning'}">${dev.connected ? '● Active' : '◌ Idle'}</span>
              <div class="deck-info">
                <strong>${escapeHtml(dev.deviceName)}</strong>
                <div class="deck-meta"><span>Last activity: ${formatRelativeDate(dev.lastActivityAt)}</span></div>
              </div>
              <button class="btn btn-danger btn-sm" type="button" data-disconnect="${escapeHtml(dev.deviceId)}">Disconnect</button>
            </div>
          `).join('') : `
            <div style="padding:12px;border-radius:10px;background:var(--surface-2);font-size:12px;color:var(--muted);text-align:center;">
              Waiting for smartphone connection…
            </div>
          `}
        </section>

        <div class="modal-footer" style="justify-content:space-between;">
          <button class="btn btn-danger btn-sm" id="endRemoteSessionBtn" type="button">End Remote Session</button>
          <button class="btn btn-primary" type="button" data-close>Hide Dialog (Keep Active)</button>
        </div>
      </div>
    `;

    bindEvents(targetUrl);
  }

  function bindEvents(targetUrl) {
    backdrop.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    backdrop.querySelectorAll('[data-net-mode]').forEach(b => {
      b.addEventListener('click', () => {
        const nextMode = b.dataset.netMode;
        state.connectionMode = nextMode;
        state.backendError = '';
        state.transportMode = nextMode === 'internet' && !state.internetOrigin ? 'offline' : 'connecting';
        render();
        onModeChange?.(state.connectionMode, state.internetOrigin);
      });
    });
    backdrop.querySelector('#applyInternetBtn')?.addEventListener('click', () => {
      const val = (backdrop.querySelector('#internetBackendInput')?.value || '').trim().replace(/\/+$/, '');
      state.internetOrigin = val;
      state.backendError = '';
      state.pairingCode = '';
      state.pairingExpiresAt = null;
      state.transportMode = val ? 'connecting' : 'offline';
      render();
      onModeChange?.(state.connectionMode, val);
    });
    backdrop.querySelector('#lanIpSelect')?.addEventListener('change', e => {
      state.selectedLanIp = e.target.value;
      render();
    });
    backdrop.querySelector('#remoteEnabledToggle')?.addEventListener('change', e => {
      state.remoteEnabled = e.target.checked;
      onToggleRemote?.(e.target.checked);
    });
    backdrop.querySelector('#regenCodeBtn')?.addEventListener('click', async () => {
      const regen = await onRegenerateCode?.();
      if (regen?.pairingCode) {
        state.pairingCode = regen.pairingCode;
        state.pairingExpiresAt = regen.pairingExpiresAt;
        render();
      }
    });
    backdrop.querySelector('#copyRemoteUrlBtn')?.addEventListener('click', async () => {
      await navigator.clipboard?.writeText(targetUrl).catch(() => {});
    });
    backdrop.querySelectorAll('[data-approve]').forEach(b => {
      b.addEventListener('click', () => onApproveDevice?.(b.dataset.approve, true));
    });
    backdrop.querySelectorAll('[data-reject]').forEach(b => {
      b.addEventListener('click', () => onApproveDevice?.(b.dataset.reject, false));
    });
    backdrop.querySelectorAll('[data-disconnect]').forEach(b => {
      b.addEventListener('click', () => onDisconnectDevice?.(b.dataset.disconnect));
    });
    backdrop.querySelector('#disconnectAllBtn')?.addEventListener('click', () => onDisconnectAll?.());
    backdrop.querySelector('#endRemoteSessionBtn')?.addEventListener('click', async () => {
      await onEndSession?.();
      close();
    });
  }

  function close() {
    clearInterval(countdownTimer);
    backdrop.remove();
    onClose?.();
  }

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });

  countdownTimer = setInterval(() => {
    const el = backdrop.querySelector('#codeCountdownText');
    if (el) el.textContent = remainingCodeText();
  }, 1000);

  document.body.appendChild(backdrop);
  render();

  return {
    update(patch = {}) {
      const nextNet = patch.networkInfo;
      let nextSelectedIp = state.selectedLanIp;
      if (nextNet) {
        const ips = Array.isArray(nextNet.lanIps) ? nextNet.lanIps : [];
        if (!nextSelectedIp || (ips.length && !ips.includes(nextSelectedIp))) {
          nextSelectedIp = nextNet.primaryLanIp || ips[0] || '';
        }
      }
      state = { ...state, ...patch, selectedLanIp: nextSelectedIp };
      render();
    },
    close,
  };
}
