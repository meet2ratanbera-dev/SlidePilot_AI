import { AI_QUICK_ACTIONS } from '../utils/constants.js';
import { escapeHtml, renderSafeMarkdown } from '../utils/helpers.js';

export function renderAiChatView(container, {
  presentations = [],
  activeDeckMeta = null,
  extractedDeck = null,
  currentSlide = 1,
  messages = [],
  aiStatus = { configured: false, activeModel: 'gemini-4-hydrogen' },
  isSending = false,
  onSelectDeck,
  onChangeSlide,
  onSendPrompt,
  onClearChat,
  onCopyText,
}) {
  const totalSlides = extractedDeck?.totalSlides || activeDeckMeta?.slideCount || 1;
  const currentSlideObj = extractedDeck?.slides?.[currentSlide - 1];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>AI Presentation Copilot</h2>
        <p>Context-aware slide explanations, diagram analysis, summaries, and audience Q&amp;A.</p>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="badge ${aiStatus.configured ? 'badge-success' : 'badge-warning'}">
          ${aiStatus.configured ? `● ${escapeHtml(aiStatus.activeProvider || 'gemini')} · ${escapeHtml(aiStatus.activeModel || 'gemini-4-hydrogen')}` : '⚠ API Key Not Configured'}
        </span>
        <button class="btn btn-sm" id="aiClearBtn" type="button" ${!messages.length ? 'disabled' : ''}>Clear chat</button>
      </div>
    </div>

    ${!aiStatus.configured ? `
      <div class="card" style="margin-bottom:16px;border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.08);">
        <strong>No AI provider configured yet</strong>
        <p style="margin:6px 0 0;font-size:12px;color:var(--text-secondary);">
          Add a free <code>GEMINI_API_KEY</code> (Google AI Studio), <code>OPENROUTER_API_KEY</code> (<code>openrouter/free</code>), or enable local free <code>OLLAMA_ENABLED=true</code> in <code>.env</code> and run <code>npm run dev</code>. Keys stay strictly on the Node backend.
        </p>
      </div>
    ` : ''}

    <div class="ai-layout">
      <section class="ai-chat-card">
        <div class="ai-context-bar">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
            <span style="color:var(--muted);">Deck:</span>
            <select class="select" id="aiDeckSelect" style="width:auto;min-width:190px;padding:6px 10px;">
              ${presentations.length ? presentations.map(d => `<option value="${escapeHtml(d.id)}" ${d.id === activeDeckMeta?.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('') : '<option value="">No uploaded decks</option>'}
            </select>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
            <span style="color:var(--muted);">Slide:</span>
            <input class="input" id="aiSlideNumber" type="number" min="1" max="${totalSlides}" value="${Math.min(currentSlide, totalSlides)}" style="width:74px;padding:6px 10px;" />
            <span style="color:var(--muted);">of ${totalSlides}</span>
          </label>
          <span style="font-size:12px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px;">
            ${currentSlideObj ? escapeHtml(currentSlideObj.title) : 'Select a deck to index slides'}
          </span>
        </div>

        <div class="ai-quick-chips">
          ${AI_QUICK_ACTIONS.map(act => `
            <button class="btn btn-sm" type="button" data-ai-action="${act.id}" ${!activeDeckMeta || isSending ? 'disabled' : ''}>${escapeHtml(act.label)}</button>
          `).join('')}
        </div>

        <div class="ai-messages" id="aiMessagesList">
          ${messages.length ? messages.map(msg => `
            <div class="ai-msg ${msg.role === 'user' ? 'user' : 'assistant'}">
              <div class="ai-avatar">${msg.role === 'user' ? 'You' : 'AI'}</div>
              <div class="ai-bubble">
                ${msg.role === 'user'
                  ? `<p style="margin:0;">${escapeHtml(msg.content)}</p>`
                  : `<div class="ai-markdown">${renderSafeMarkdown(msg.content)}${msg.streaming ? '<span class="typing-cursor">▍</span>' : ''}</div>`
                }
                <div class="ai-bubble-meta">
                  <span>Slide #${msg.slideNumber || 1}</span>
                  ${msg.role === 'assistant' && !msg.streaming ? `<button class="btn btn-ghost btn-sm" type="button" data-copy-msg="${escapeHtml(msg.id)}" style="padding:2px 7px;font-size:11px;">Copy</button>` : ''}
                </div>
              </div>
            </div>
          `).join('') : `
            <div class="empty-block" style="margin:auto;">
              <strong>Ask anything about your presentation</strong>
              <span>Use a quick action above or type a question below. SlidePilot grounds answers in your slide text and speaker notes.</span>
            </div>
          `}
        </div>

        <form class="ai-composer" id="aiChatForm">
          <textarea class="textarea" id="aiPromptInput" rows="2" placeholder="${activeDeckMeta ? 'Ask AI to explain a slide, summarize the deck, find a topic, or prepare Q&A…' : 'Upload or select a presentation first…'}" ${!activeDeckMeta || isSending ? 'disabled' : ''}></textarea>
          <button class="btn btn-primary" type="submit" ${!activeDeckMeta || isSending ? 'disabled' : ''}>${isSending ? 'Thinking…' : 'Send →'}</button>
        </form>
      </section>

      <aside class="card" style="display:grid;gap:12px;align-content:start;">
        <div>
          <h3 style="margin:0;font-size:15px;">Active Slide Context</h3>
          <small style="color:var(--muted);">What SlidePilot AI sees for Slide #${currentSlide}</small>
        </div>
        <div class="thumb-canvas" style="border:1px solid var(--border);border-radius:10px;">
          ${currentSlideObj?.thumbnailHtml || '<span style="color:#94a3b8;font-size:12px;">No slide loaded</span>'}
        </div>
        <div style="font-size:12px;color:var(--text-secondary);max-height:220px;overflow:auto;padding:10px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border);">
          <strong>${escapeHtml(currentSlideObj?.title || 'No slide selected')}</strong>
          <p style="margin:6px 0 0;white-space:pre-wrap;">${escapeHtml((currentSlideObj?.text || 'No extracted text on this slide.').slice(0, 700))}</p>
        </div>
      </aside>
    </div>
  `;

  const msgBox = container.querySelector('#aiMessagesList');
  if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

  container.querySelector('#aiDeckSelect')?.addEventListener('change', e => {
    if (e.target.value) onSelectDeck?.(e.target.value);
  });
  container.querySelector('#aiSlideNumber')?.addEventListener('change', e => {
    onChangeSlide?.(Math.max(1, Math.min(totalSlides, Number(e.target.value) || 1)));
  });
  container.querySelector('#aiClearBtn')?.addEventListener('click', () => onClearChat?.());

  container.querySelectorAll('[data-ai-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = AI_QUICK_ACTIONS.find(a => a.id === btn.dataset.aiAction);
      if (action) onSendPrompt?.(action.prompt, action.id, action.id === 'diagram');
    });
  });

  container.querySelectorAll('[data-copy-msg]').forEach(btn => {
    btn.addEventListener('click', () => {
      const msg = messages.find(m => m.id === btn.dataset.copyMsg);
      if (msg) onCopyText?.(msg.content);
    });
  });

  const form = container.querySelector('#aiChatForm');
  const input = container.querySelector('#aiPromptInput');
  form?.addEventListener('submit', e => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    input.value = '';
    onSendPrompt?.(val, 'chat', false);
  });
  input?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
}
