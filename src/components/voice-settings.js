import { VOICE_LANGUAGES } from '../utils/constants.js';
import { escapeHtml, formatRelativeDate } from '../utils/helpers.js';

export function renderVoiceView(container, {
  voiceState,
  onToggleVoice,
  onLanguageChange,
  onTtsChange,
  onWakeGateChange,
}) {
  const history = voiceState?.history || [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Voice Commands &amp; Intelligence</h2>
        <p>Fast local regex parsing with AI intent fallback, multilingual support, and spoken confirmation.</p>
      </div>
      <button class="btn ${voiceState.enabled ? 'btn-danger' : 'btn-primary'}" id="voiceViewToggleBtn" type="button">
        ${voiceState.enabled ? '⏹ Stop Listening' : '🎙 Start Listening'}
      </button>
    </div>

    <div class="settings-grid" style="margin-bottom:20px;">
      <div class="setting-row">
        <div>
          <strong>Recognition Language</strong>
          <small>Choose the spoken language for browser SpeechRecognition.</small>
        </div>
        <select class="select" id="voiceViewLang" style="width:auto;min-width:190px;">
          ${VOICE_LANGUAGES.map(l => `<option value="${l.code}" ${voiceState.language === l.code ? 'selected' : ''}>${escapeHtml(l.label)}</option>`).join('')}
        </select>
      </div>

      <div class="setting-row">
        <div>
          <strong>Spoken Confirmation (SpeechSynthesis)</strong>
          <small>Speak short confirmations such as “Moving to slide five.”</small>
        </div>
        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
          <input id="voiceViewTts" type="checkbox" ${voiceState.ttsEnabled ? 'checked' : ''} />
          <span>Enabled</span>
        </label>
      </div>

      <div class="setting-row">
        <div>
          <strong>Wake-Word Mode (“Hey SlidePilot”)</strong>
          <small>
            ${voiceState.hasDedicatedSpotter
              ? 'Dedicated local keyword spotter active.'
              : 'No always-on native KWS engine is attached. Enabling this applies an explicit prefix gate during manual listening sessions.'}
          </small>
        </div>
        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
          <input id="voiceViewWakeGate" type="checkbox" ${voiceState.wakeGateEnabled ? 'checked' : ''} />
          <span>Require “Hey SlidePilot” prefix</span>
        </label>
      </div>
    </div>

    <div class="dashboard-split">
      <section class="card">
        <h3 style="margin:0 0 12px;font-size:16px;">Supported Voice Commands</h3>
        <div style="display:grid;gap:10px;font-size:13px;">
          <div><strong>Navigation:</strong> “Next slide”, “Previous slide”, “Go to slide 5”, “First slide”, “Last slide”, “Move back two slides”</div>
          <div><strong>Search:</strong> “Find slide about machine learning”, “Open architecture slide”, “Show conclusion”</div>
          <div><strong>Zoom &amp; Focus:</strong> “Zoom in”, “Zoom out”, “Reset zoom”, “Focus on diagram”, “Show the left side”</div>
          <div><strong>Presentation:</strong> “Pause presentation”, “Resume presentation”, “End presentation”, “Again”</div>
          <div><strong>AI Copilot:</strong> “Explain this slide”, “Summarize this slide”, “What is this diagram?”, “What should I explain next?”, “Ask AI about …”</div>
        </div>
      </section>

      <section class="card">
        <h3 style="margin:0 0 12px;font-size:16px;">Command Execution History</h3>
        ${history.length ? `
          <div style="display:grid;gap:8px;max-height:280px;overflow:auto;">
            ${history.map(item => `
              <div class="deck-row" style="padding:10px 12px;">
                <span class="badge ${item.success ? 'badge-success' : 'badge-warning'}">${item.success ? '✓' : '?'} ${escapeHtml(item.source)}</span>
                <div class="deck-info">
                  <strong>“${escapeHtml(item.transcript)}”</strong>
                  <div class="deck-meta"><span>${escapeHtml(item.label)}</span><span>•</span><span>${formatRelativeDate(item.timestamp)}</span></div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty-block">
            <strong>No voice commands recorded yet</strong>
            <span>Start listening above or from the Presenter Console to see executed commands here.</span>
          </div>
        `}
      </section>
    </div>
  `;

  container.querySelector('#voiceViewToggleBtn').addEventListener('click', onToggleVoice);
  container.querySelector('#voiceViewLang').addEventListener('change', e => onLanguageChange(e.target.value));
  container.querySelector('#voiceViewTts').addEventListener('change', e => onTtsChange(e.target.checked));
  container.querySelector('#voiceViewWakeGate').addEventListener('change', e => onWakeGateChange(e.target.checked));
}
