import { VOICE_LANGUAGES } from '../utils/constants.js';
import { escapeHtml, formatRelativeDate } from '../utils/helpers.js';

export function renderVoiceView(container, {
  voiceState,
  onToggleVoice,
  onSubmitTextCommand,
  onLanguageChange,
  onTtsChange,
  onWakeGateChange,
}) {
  const history = voiceState?.history || [];
  const prevInput = container.querySelector('#voiceTextInput');
  const hadFocus = Boolean(prevInput && document.activeElement === prevInput);
  const savedDraft = prevInput?.value || '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Voice &amp; Natural Language Commands</h2>
        <p>Unified hybrid NLU pipeline across English (IN/US), Hindi, Bengali, Hinglish, and Bengali-English mixed speech &amp; text.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <span class="badge ${voiceState.enabled ? 'badge-success' : 'badge-accent'}">
          ${voiceState.enabled ? `● Listening (${escapeHtml(voiceState.language)})` : 'Mic Ready'}
        </span>
        <button class="btn ${voiceState.enabled ? 'btn-danger' : 'btn-primary'}" id="voiceViewToggleBtn" type="button">
          ${voiceState.enabled ? '⏹ Stop Listening' : '🎙 Start Listening'}
        </button>
      </div>
    </div>

    ${voiceState?.fallbackNotice ? `
      <div class="card" style="margin-bottom:16px;border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.08);">
        <strong>Browser Speech Fallback:</strong>
        <p style="margin:6px 0 0;font-size:12.5px;color:var(--text-secondary);">${escapeHtml(voiceState.fallbackNotice)}</p>
      </div>
    ` : ''}

    <div class="card" style="margin-bottom:16px;">
      <strong style="font-size:13.5px;">Test or Send Natural Language Request (Same NLU Engine as Voice)</strong>
      <p style="margin:4px 0 10px;font-size:12px;color:var(--text-secondary);">
        Try conversational phrasing, multi-step plans (“Go to slide 5 and explain it”), Hinglish (“Agla slide samjhao”), or Banglish (“এই slide টা সহজ করে explain করো”).
      </p>
      <form id="voiceTextForm" style="display:flex;gap:8px;flex-wrap:wrap;">
        <input class="input" id="voiceTextInput" type="text" placeholder="Type a natural voice or text instruction…" style="flex:1;min-width:240px;" />
        <button class="btn btn-primary" type="submit">Run NLU →</button>
      </form>
      <div style="margin-top:8px;font-size:12px;color:var(--text-secondary);">
        Status: <span>${escapeHtml(voiceState.status || 'Ready.')}</span>
      </div>
    </div>

    <div class="settings-grid" style="margin-bottom:20px;">
      <div class="setting-row">
        <div>
          <strong>Recognition Language</strong>
          <small>Choose the spoken language for browser SpeechRecognition (text NLU detects Hindi/Bengali/mixed automatically).</small>
        </div>
        <select class="select" id="voiceViewLang" style="width:auto;min-width:190px;">
          ${VOICE_LANGUAGES.map(l => `<option value="${l.code}" ${voiceState.language === l.code ? 'selected' : ''}>${escapeHtml(l.label)}</option>`).join('')}
        </select>
      </div>

      <div class="setting-row">
        <div>
          <strong>Spoken Confirmation (SpeechSynthesis)</strong>
          <small>Speak natural short confirmations such as “Sure! Moving to slide 5.” without auto-reading long essays.</small>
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
        <h3 style="margin:0 0 12px;font-size:16px;">Natural Language Examples</h3>
        <div style="display:grid;gap:10px;font-size:13px;">
          <div><strong>Paraphrased Navigation:</strong> “Let's move forward”, “What comes after this?”, “Take me back”, “Open the fifth slide”, “Take me to the conclusion”</div>
          <div><strong>Multi-Step Plans:</strong> “Go to slide 5 and explain it”, “Explain the next slide”, “Go back and explain the diagram”</div>
          <div><strong>Multilingual &amp; Mixed:</strong> “इस स्लाइड को आसान भाषा में समझाओ”, “এই স্লাইডটা সহজ ভাষায় বুঝিয়ে দাও”, “Is topic ko simple language mein explain karo”</div>
          <div><strong>Follow-Ups &amp; Safety:</strong> “Explain it more simply”, “Give two examples”, “Hide the presentation temporarily”, “Don't move forward”</div>
          <div><strong>Tools &amp; Notes:</strong> “Activate laser pointer”, “Clear annotations”, “Generate speaker notes”</div>
        </div>
      </section>

      <section class="card">
        <h3 style="margin:0 0 12px;font-size:16px;">Command Execution &amp; Correction History</h3>
        ${history.length ? `
          <div style="display:grid;gap:8px;max-height:300px;overflow:auto;">
            ${history.map(item => `
              <div class="deck-row" style="padding:10px 12px;align-items:flex-start;">
                <span class="badge ${item.success ? 'badge-success' : 'badge-warning'}">${item.success ? '✓' : '?'} ${escapeHtml(item.source || 'nlu')}</span>
                <div class="deck-info" style="min-width:0;flex:1;">
                  <strong>“${escapeHtml(item.transcript)}”</strong>
                  <div class="deck-meta" style="flex-wrap:wrap;">
                    <span>${escapeHtml(item.label)}</span>
                    ${item.intent ? `<span>•</span><span>${escapeHtml(item.intent)}</span>` : ''}
                    ${typeof item.confidence === 'number' ? `<span>•</span><span>${Math.round(item.confidence * 100)}%</span>` : ''}
                    <span>•</span><span>${formatRelativeDate(item.timestamp)}</span>
                  </div>
                </div>
                <button class="btn btn-ghost btn-sm" type="button" data-edit-transcript="${escapeHtml(item.transcript)}" title="Edit &amp; re-run misheard transcription">✎ Edit</button>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty-block">
            <strong>No commands recorded yet</strong>
            <span>Start listening above or submit a natural-language phrase to inspect NLU intent, confidence, and correction controls here.</span>
          </div>
        `}
      </section>
    </div>
  `;

  container.querySelector('#voiceViewToggleBtn').addEventListener('click', onToggleVoice);
  container.querySelector('#voiceViewLang').addEventListener('change', e => onLanguageChange(e.target.value));
  container.querySelector('#voiceViewTts').addEventListener('change', e => onTtsChange(e.target.checked));
  container.querySelector('#voiceViewWakeGate').addEventListener('change', e => onWakeGateChange(e.target.checked));

  const textForm = container.querySelector('#voiceTextForm');
  const textInput = container.querySelector('#voiceTextInput');
  if (textInput && savedDraft) textInput.value = savedDraft;
  if (textInput && hadFocus) textInput.focus();
  textForm?.addEventListener('submit', async e => {
    e.preventDefault();
    const val = textInput?.value?.trim();
    if (!val) return;
    textInput.value = '';
    await onSubmitTextCommand?.(val);
  });

  container.querySelectorAll('[data-edit-transcript]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!textInput) return;
      textInput.value = btn.dataset.editTranscript || '';
      textInput.focus();
    });
  });
}
