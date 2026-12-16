import { escapeHtml } from '../utils/helpers.js';

export function renderSettingsView(container, {
  theme = 'dark',
  supabaseConfigured = false,
  storageBucket = 'presentations',
  user = null,
  aiStatus = { configured: false, activeProvider: 'gemini', activeModel: 'gemini-4-hydrogen' },
  onThemeChange,
  onOpenAuthModal,
  onSignOut,
}) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Settings &amp; Integrations</h2>
        <p>Configure appearance, Supabase backend status, authentication, and AI provider status.</p>
      </div>
    </div>

    <div class="settings-grid">
      <div class="setting-row">
        <div>
          <strong>Appearance Theme</strong>
          <small>Switch between dark navy glassmorphism and high-contrast light mode.</small>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn ${theme === 'dark' ? 'btn-primary' : ''}" type="button" data-theme-opt="dark">Dark Navy</button>
          <button class="btn ${theme === 'light' ? 'btn-primary' : ''}" type="button" data-theme-opt="light">Light</button>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <strong>Supabase Backend &amp; Storage (Bucket: ${escapeHtml(storageBucket)})</strong>
          <small>
            ${supabaseConfigured
              ? 'All authentication, presentations, speaker notes, AI chat history, and analytics are stored in Supabase with Row Level Security.'
              : 'Supabase configuration is required. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'}
          </small>
        </div>
        <span class="badge ${supabaseConfigured ? 'badge-success' : 'badge-warning'}">${supabaseConfigured ? 'Connected' : 'Setup Needed'}</span>
      </div>

      <div class="setting-row">
        <div>
          <strong>Account &amp; Profile (Supabase Auth)</strong>
          <small>Signed in as <strong>${escapeHtml(user?.name || '')}</strong> (${escapeHtml(user?.email || '')})</small>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn" id="settingsAuthBtn" type="button">Switch Account</button>
          <button class="btn btn-danger" id="settingsSignOutBtn" type="button">Sign out</button>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <strong>AI Copilot Backend (${escapeHtml(aiStatus.activeProvider || 'gemini')} · ${escapeHtml(aiStatus.activeModel || 'gemini-4-hydrogen')})</strong>
          <small>
            ${aiStatus.configured
              ? 'Connected securely through the backend API server. API keys never enter browser code.'
              : 'Not configured yet. Copy .env.example to .env and add GEMINI_API_KEY.'}
          </small>
        </div>
        <span class="badge ${aiStatus.configured ? 'badge-success' : 'badge-warning'}">${aiStatus.configured ? 'Connected' : 'Setup Needed'}</span>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-theme-opt]').forEach(btn => {
    btn.addEventListener('click', () => onThemeChange?.(btn.dataset.themeOpt));
  });
  container.querySelector('#settingsAuthBtn')?.addEventListener('click', onOpenAuthModal);
  container.querySelector('#settingsSignOutBtn')?.addEventListener('click', onSignOut);
}
