import { escapeHtml } from '../utils/helpers.js';

let container = null;

function ensureContainer() {
  if (container && document.body.contains(container)) return container;
  container = document.createElement('div');
  container.className = 'toast-container';
  container.setAttribute('aria-live', 'polite');
  document.body.appendChild(container);
  return container;
}

export function showToast(message, { type = 'info', duration = 3500 } = {}) {
  const root = ensureContainer();
  const item = document.createElement('div');
  item.className = `toast-item toast-${type}`;
  const icon = type === 'success' ? '✓' : type === 'warning' ? '⚠' : type === 'error' ? '✕' : '✦';
  item.innerHTML = `<span aria-hidden="true">${icon}</span><span>${escapeHtml(message)}</span>`;
  root.appendChild(item);

  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transform = 'translateY(6px)';
    item.style.transition = 'opacity 180ms ease, transform 180ms ease';
    setTimeout(() => item.remove(), 200);
  }, duration);
}
