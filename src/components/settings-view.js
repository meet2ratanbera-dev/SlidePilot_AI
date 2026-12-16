import { VOICE_LANGUAGES } from '../utils/constants.js';
import { escapeHtml, formatBytes } from '../utils/helpers.js';

export function renderSettingsView(container, {
  preferences = {},
  storageMode = 'local',
  cloudAvailable = false,
  storageUsage = { deckCount: 0, totalBytes: 0 },
  user = null,
  aiStatus = { configured: false, activeProvider: 'ollama', activeModel: 'llama3.2', priority: [] },
  onPreferenceChange,
  onResetPreferences,
  onStorageModeChange,
  onExportBackup,
  onImportBackup,
  onClearLocalData,
  onOpenAuthModal,
  onSignOut,
}) {
  const theme = preferences.theme || 'dark';
  const uiScale = Number(preferences.ui_scale || 1);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Settings &amp; Integrations</h2>
        <p>Centralized appearance, voice, AI provider priority, presenter defaults, accessibility, and backup controls.</p>
      </div>
      <button class="btn btn-sm" id="resetPrefsBtn" type="button">Reset Preferences</button>
    </div>

    <div class="settings-grid">
      <!-- 1. Appearance -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">1. Appearance</h3>
        <div class="setting-row">
          <div>
            <strong>Color Theme</strong>
            <small>Choose dark navy glassmorphism, light mode, or follow your OS theme.</small>
          </div>
          <div style="display:flex;gap:8px;">
            ${['dark', 'light', 'system'].map(opt => `
              <button class="btn btn-sm ${theme === opt ? 'btn-primary' : ''}" type="button" data-pref-theme="${opt}">${opt[0].toUpperCase() + opt.slice(1)}</button>
            `).join('')}
          </div>
        </div>
        <div class="setting-row">
          <div>
            <strong>Interface Scaling</strong>
            <small>Adjust base typography and control sizing (${Math.round(uiScale * 100)}%).</small>
          </div>
          <select class="select" id="prefUiScale" style="width:auto;">
            <option value="0.9" ${uiScale === 0.9 ? 'selected' : ''}>Compact (90%)</option>
            <option value="1" ${uiScale === 1 ? 'selected' : ''}>Default (100%)</option>
            <option value="1.1" ${uiScale === 1.1 ? 'selected' : ''}>Comfortable (110%)</option>
          </select>
        </div>
      </section>

      <!-- 2. Voice & Language -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">2. Voice &amp; Language</h3>
        <div class="setting-row">
          <div>
            <strong>Recognition &amp; TTS Language</strong>
            <small>Applies across Presenter Console, Voice Commands, and Rehearsal Mode.</small>
          </div>
          <select class="select" id="prefVoiceLang" style="width:auto;">
            ${VOICE_LANGUAGES.map(l => `<option value="${l.code}" ${preferences.voice_language === l.code ? 'selected' : ''}>${escapeHtml(l.label)}</option>`).join('')}
          </select>
        </div>
        <div class="setting-row">
          <div>
            <strong>Spoken Confirmation &amp; Wake Gate</strong>
            <small>Configure voice feedback audio and optional “Hey SlidePilot” prefix gating.</small>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
              <input id="prefVoiceTts" type="checkbox" ${preferences.voice_tts !== false ? 'checked' : ''} /> Spoken feedback
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
              <input id="prefWakeWord" type="checkbox" ${preferences.wake_word ? 'checked' : ''} /> Wake gate
            </label>
          </div>
        </div>
        <div class="setting-row">
          <div>
            <strong>Speech Rate &amp; Volume</strong>
            <small>Rate ${preferences.voice_rate ?? 1.04}x · Volume ${Math.round((preferences.voice_volume ?? 1) * 100)}%</small>
          </div>
          <div style="display:flex;gap:12px;align-items:center;">
            <label style="font-size:12px;">Rate <input id="prefVoiceRate" type="range" min="0.75" max="1.5" step="0.05" value="${preferences.voice_rate ?? 1.04}" /></label>
            <label style="font-size:12px;">Vol <input id="prefVoiceVol" type="range" min="0" max="1" step="0.1" value="${preferences.voice_volume ?? 1}" /></label>
          </div>
        </div>
      </section>

      <!-- 3. AI Preferences -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">3. AI Preferences</h3>
        <div class="setting-row">
          <div>
            <strong>Preferred AI Provider (${escapeHtml(aiStatus.activeProvider || 'local-fallback')})</strong>
            <small>Fallback chain: ${(aiStatus.priority || ['ollama', 'gemini', 'groq', 'openrouter']).join(' → ')} → Local Fallback.</small>
          </div>
          <select class="select" id="prefAiProvider" style="width:auto;">
            <option value="auto" ${preferences.ai_provider === 'auto' ? 'selected' : ''}>Auto (Free Priority Chain)</option>
            <option value="ollama" ${preferences.ai_provider === 'ollama' ? 'selected' : ''}>Ollama (Free Local)</option>
            <option value="gemini" ${preferences.ai_provider === 'gemini' ? 'selected' : ''}>Google Gemini (Free Tier)</option>
            <option value="groq" ${preferences.ai_provider === 'groq' ? 'selected' : ''}>Groq (Free Developer)</option>
            <option value="openrouter" ${preferences.ai_provider === 'openrouter' ? 'selected' : ''}>OpenRouter (:free only)</option>
          </select>
        </div>
        <div class="setting-row">
          <div>
            <strong>AI Response Style &amp; Streaming</strong>
            <small>Control answer verbosity and live token streaming.</small>
          </div>
          <div style="display:flex;gap:10px;align-items:center;">
            <select class="select" id="prefAiStyle" style="width:auto;">
              <option value="concise" ${preferences.ai_response_style === 'concise' ? 'selected' : ''}>Concise</option>
              <option value="balanced" ${preferences.ai_response_style === 'balanced' ? 'selected' : ''}>Balanced</option>
              <option value="detailed" ${preferences.ai_response_style === 'detailed' ? 'selected' : ''}>Detailed</option>
            </select>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
              <input id="prefAiStream" type="checkbox" ${preferences.ai_streaming !== false ? 'checked' : ''} /> Stream
            </label>
          </div>
        </div>
      </section>

      <!-- 4. Presentation Controls -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">4. Presentation Controls</h3>
        <div class="setting-row">
          <div>
            <strong>Pointer &amp; Spotlight Defaults</strong>
            <small>Default laser pointer size and spotlight radius.</small>
          </div>
          <div style="display:flex;gap:10px;align-items:center;">
            <select class="select" id="prefPointerSize" style="width:auto;">
              <option value="sm" ${preferences.pointer_size === 'sm' ? 'selected' : ''}>Laser Small</option>
              <option value="md" ${preferences.pointer_size === 'md' ? 'selected' : ''}>Laser Medium</option>
              <option value="lg" ${preferences.pointer_size === 'lg' ? 'selected' : ''}>Laser Large</option>
            </select>
            <label style="font-size:12px;">Spot <input id="prefSpotRadius" type="range" min="0.08" max="0.34" step="0.02" value="${preferences.spotlight_radius ?? 0.16}" /></label>
          </div>
        </div>
        <div class="setting-row">
          <div>
            <strong>Default Zoom &amp; Mode</strong>
            <small>Preferred launch mode and initial zoom (${Math.round((preferences.default_zoom ?? 1) * 100)}%).</small>
          </div>
          <div style="display:flex;gap:10px;align-items:center;">
            <select class="select" id="prefDefaultMode" style="width:auto;">
              <option value="projector" ${preferences.default_presentation_mode === 'projector' ? 'selected' : ''}>Projector Mode</option>
              <option value="rehearsal" ${preferences.default_presentation_mode === 'rehearsal' ? 'selected' : ''}>Rehearsal Mode</option>
            </select>
          </div>
        </div>
      </section>

      <!-- 5. Accessibility -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">5. Accessibility</h3>
        <div class="setting-row">
          <div>
            <strong>Reduced Motion &amp; Keyboard Shortcuts</strong>
            <small>Minimize slide/UI animations and control global presenter hotkeys.</small>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
              <input id="prefReducedMotion" type="checkbox" ${preferences.reduced_motion ? 'checked' : ''} /> Reduced motion
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
              <input id="prefShortcuts" type="checkbox" ${preferences.keyboard_shortcuts_enabled !== false ? 'checked' : ''} /> Keyboard shortcuts
            </label>
          </div>
        </div>
      </section>

      <!-- 6. Storage & Synchronization -->
      <section class="card" style="display:grid;gap:12px;">
        <h3 style="margin:0;font-size:15px;">6. Storage, Account &amp; Backup</h3>
        <div class="setting-row">
          <div>
            <strong>Storage Mode (${storageMode === 'cloud' ? 'Cloud Mode' : 'Local Mode'})</strong>
            <small>
              Local IndexedDB usage: ${storageUsage.deckCount} deck(s) (${formatBytes(storageUsage.totalBytes)}).
              ${cloudAvailable
                ? 'Supabase is configured. Switch freely without deleting local decks.'
                : 'Running 100% locally in IndexedDB. Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to enable optional Cloud Mode.'}
            </small>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-sm ${storageMode === 'local' ? 'btn-primary' : ''}" type="button" data-storage-mode="local">Local Mode</button>
            <button class="btn btn-sm ${storageMode === 'cloud' ? 'btn-primary' : ''}" type="button" data-storage-mode="cloud" ${!cloudAvailable ? 'disabled' : ''}>Cloud Mode</button>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <strong>Data Backup &amp; Restore</strong>
            <small>Export all decks, notes, AI chats, analytics, and rehearsals as JSON, or import a backup.</small>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm" id="exportBackupBtn" type="button">Export All Data</button>
            <label class="btn btn-sm" for="importBackupInput" style="cursor:pointer;">Import Backup</label>
            <input id="importBackupInput" type="file" accept="application/json,.json" hidden />
            <button class="btn btn-danger btn-sm" id="clearLocalDataBtn" type="button">Delete Local Data</button>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <strong>Account (${escapeHtml(user?.mode === 'cloud' ? 'Supabase Cloud' : 'Local Account')})</strong>
            <small>Signed in as <strong>${escapeHtml(user?.name || '')}</strong> (${escapeHtml(user?.email || '')})</small>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-sm" id="settingsAuthBtn" type="button">Switch Account</button>
            <button class="btn btn-danger btn-sm" id="settingsSignOutBtn" type="button">Sign out</button>
          </div>
        </div>
      </section>
    </div>
  `;

  container.querySelector('#resetPrefsBtn')?.addEventListener('click', () => onResetPreferences?.());
  container.querySelectorAll('[data-pref-theme]').forEach(btn => {
    btn.addEventListener('click', () => onPreferenceChange?.('theme', btn.dataset.prefTheme));
  });
  container.querySelector('#prefUiScale')?.addEventListener('change', e => onPreferenceChange?.('ui_scale', Number(e.target.value)));
  container.querySelector('#prefVoiceLang')?.addEventListener('change', e => onPreferenceChange?.('voice_language', e.target.value));
  container.querySelector('#prefVoiceTts')?.addEventListener('change', e => onPreferenceChange?.('voice_tts', e.target.checked));
  container.querySelector('#prefWakeWord')?.addEventListener('change', e => onPreferenceChange?.('wake_word', e.target.checked));
  container.querySelector('#prefVoiceRate')?.addEventListener('change', e => onPreferenceChange?.('voice_rate', Number(e.target.value)));
  container.querySelector('#prefVoiceVol')?.addEventListener('change', e => onPreferenceChange?.('voice_volume', Number(e.target.value)));
  container.querySelector('#prefAiProvider')?.addEventListener('change', e => onPreferenceChange?.('ai_provider', e.target.value));
  container.querySelector('#prefAiStyle')?.addEventListener('change', e => onPreferenceChange?.('ai_response_style', e.target.value));
  container.querySelector('#prefAiStream')?.addEventListener('change', e => onPreferenceChange?.('ai_streaming', e.target.checked));
  container.querySelector('#prefPointerSize')?.addEventListener('change', e => onPreferenceChange?.('pointer_size', e.target.value));
  container.querySelector('#prefSpotRadius')?.addEventListener('change', e => onPreferenceChange?.('spotlight_radius', Number(e.target.value)));
  container.querySelector('#prefDefaultMode')?.addEventListener('change', e => onPreferenceChange?.('default_presentation_mode', e.target.value));
  container.querySelector('#prefReducedMotion')?.addEventListener('change', e => onPreferenceChange?.('reduced_motion', e.target.checked));
  container.querySelector('#prefShortcuts')?.addEventListener('change', e => onPreferenceChange?.('keyboard_shortcuts_enabled', e.target.checked));

  container.querySelectorAll('[data-storage-mode]').forEach(btn => {
    btn.addEventListener('click', () => onStorageModeChange?.(btn.dataset.storageMode));
  });
  container.querySelector('#exportBackupBtn')?.addEventListener('click', () => onExportBackup?.());
  container.querySelector('#importBackupInput')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onImportBackup?.(file);
  });
  container.querySelector('#clearLocalDataBtn')?.addEventListener('click', () => onClearLocalData?.());
  container.querySelector('#settingsAuthBtn')?.addEventListener('click', onOpenAuthModal);
  container.querySelector('#settingsSignOutBtn')?.addEventListener('click', onSignOut);
}
