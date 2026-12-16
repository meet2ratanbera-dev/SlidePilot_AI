import { escapeHtml } from '../utils/helpers.js';

export function showConfirmModal({
  title = 'Confirm action',
  message = 'Are you sure?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
} = {}) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    backdrop.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header">
          <h3>${escapeHtml(title)}</h3>
          <button class="btn btn-ghost btn-icon" type="button" data-close aria-label="Close">×</button>
        </div>
        <p style="color:var(--text-secondary);margin:0;">${escapeHtml(message)}</p>
        <div class="modal-footer">
          <button class="btn" type="button" data-cancel>${escapeHtml(cancelText)}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    const cleanup = result => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      resolve(result);
    };

    const onKeyDown = event => {
      if (event.key === 'Escape') cleanup(false);
    };

    document.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', event => {
      if (event.target === backdrop) cleanup(false);
    });
    backdrop.querySelector('[data-close]').addEventListener('click', () => cleanup(false));
    backdrop.querySelector('[data-cancel]').addEventListener('click', () => cleanup(false));
    backdrop.querySelector('[data-confirm]').addEventListener('click', () => cleanup(true));

    document.body.appendChild(backdrop);
    backdrop.querySelector('[data-confirm]').focus();
  });
}

export function showPromptModal({
  title = 'Edit',
  label = 'Value',
  initialValue = '',
  placeholder = '',
  confirmText = 'Save',
  selectOptions = null,
  selectLabel = 'Category',
  initialSelect = '',
} = {}) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const selectHtml = Array.isArray(selectOptions)
      ? `<label style="display:grid;gap:6px;margin-top:12px;font-size:12px;color:var(--text-secondary);font-weight:600;">
          ${escapeHtml(selectLabel)}
          <select class="select" data-select>
            ${selectOptions.map(opt => `<option value="${escapeHtml(opt)}" ${opt === initialSelect ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
          </select>
        </label>`
      : '';

    backdrop.innerHTML = `
      <form class="modal-dialog">
        <div class="modal-header">
          <h3>${escapeHtml(title)}</h3>
          <button class="btn btn-ghost btn-icon" type="button" data-close aria-label="Close">×</button>
        </div>
        <label style="display:grid;gap:6px;font-size:12px;color:var(--text-secondary);font-weight:600;">
          ${escapeHtml(label)}
          <input class="input" type="text" data-input value="${escapeHtml(initialValue)}" placeholder="${escapeHtml(placeholder)}" required maxlength="120" />
        </label>
        ${selectHtml}
        <div class="modal-footer">
          <button class="btn" type="button" data-cancel>Cancel</button>
          <button class="btn btn-primary" type="submit">${escapeHtml(confirmText)}</button>
        </div>
      </form>
    `;

    const cleanup = result => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      resolve(result);
    };

    const onKeyDown = event => {
      if (event.key === 'Escape') cleanup(null);
    };

    document.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', event => {
      if (event.target === backdrop) cleanup(null);
    });
    backdrop.querySelector('[data-close]').addEventListener('click', () => cleanup(null));
    backdrop.querySelector('[data-cancel]').addEventListener('click', () => cleanup(null));
    backdrop.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const value = backdrop.querySelector('[data-input]').value.trim();
      const category = backdrop.querySelector('[data-select]')?.value;
      cleanup(selectOptions ? { value, category } : value);
    });

    document.body.appendChild(backdrop);
    const input = backdrop.querySelector('[data-input]');
    input.focus();
    input.select();
  });
}
