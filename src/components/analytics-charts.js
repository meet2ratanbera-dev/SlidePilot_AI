import { escapeHtml } from '../utils/helpers.js';

export function renderBarChartSvg(items = [], { emptyText = 'No recorded data yet.' } = {}) {
  if (!items.length) {
    return `<div class="empty-block"><span>${escapeHtml(emptyText)}</span></div>`;
  }
  const maxVal = Math.max(1, ...items.map(i => i.value));
  return `
    <div style="display:grid;gap:10px;">
      ${items.map(item => {
        const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
        return `
          <div style="display:grid;gap:4px;">
            <div style="display:flex;justify-content:space-between;font-size:12px;">
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:75%;">${escapeHtml(item.label)}</span>
              <strong>${escapeHtml(item.displayValue ?? item.value)}</strong>
            </div>
            <div style="height:8px;border-radius:99px;background:var(--surface-2);overflow:hidden;">
              <div style="height:100%;width:${pct}%;border-radius:99px;background:var(--gradient-brand);"></div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderVoiceDonutSvg({ success = 0, failed = 0 }) {
  const total = success + failed;
  if (!total) {
    return `<div class="empty-block"><span>No voice commands executed yet.</span></div>`;
  }
  const pct = Math.round((success / total) * 100);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dash = (pct / 100) * circumference;

  return `
    <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
      <svg width="116" height="116" viewBox="0 0 116 116" aria-label="Voice command accuracy">
        <circle cx="58" cy="58" r="${radius}" fill="none" stroke="rgba(148,163,214,0.2)" stroke-width="12" />
        <circle cx="58" cy="58" r="${radius}" fill="none" stroke="#34d399" stroke-width="12"
          stroke-dasharray="${dash} ${circumference}" stroke-linecap="round"
          transform="rotate(-90 58 58)" />
        <text x="58" y="63" text-anchor="middle" fill="currentColor" font-size="18" font-weight="700">${pct}%</text>
      </svg>
      <div style="display:grid;gap:6px;font-size:13px;">
        <div><span style="color:var(--teal);">●</span> Successful: <strong>${success}</strong></div>
        <div><span style="color:var(--danger);">●</span> Unrecognized / Failed: <strong>${failed}</strong></div>
        <div style="color:var(--muted);font-size:12px;">Total commands: ${total}</div>
      </div>
    </div>
  `;
}
