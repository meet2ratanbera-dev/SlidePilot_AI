import { PRESENTATION_CATEGORIES, STORAGE_KEYS } from './utils/constants.js';
import { escapeHtml, renderSafeMarkdown } from './utils/helpers.js';
import { databaseService } from './services/database-service.js';
import { storageService } from './services/storage-service.js';
import { authService } from './services/auth-service.js';
import { extractPresentationDeck } from './services/presentation-service.js';
import { aiService } from './services/ai-service.js';
import { speakText, stopSpeaking } from './services/speech-service.js';
import { fileManager } from './modules/file-manager.js';
import { createPresentationManager } from './modules/presentation-manager.js';
import { createLaserController } from './modules/laser-pointer.js';
import { createAnnotationController } from './modules/annotations.js';
import { createSpotlightController } from './modules/spotlight.js';
import { createVoiceController } from './modules/voice-controller.js';
import { createAiAssistant } from './modules/ai-assistant.js';
import { aggregateAnalytics, createAnalyticsTracker } from './modules/analytics.js';
import { showToast } from './components/toast.js';
import { showConfirmModal, showPromptModal } from './components/modal.js';
import { renderSidebar, setActiveNav, updateSidebarUser } from './components/sidebar.js';
import { renderDashboardView } from './components/dashboard.js';
import { renderLibraryView } from './components/library.js';
import { createPresenterConsoleView } from './components/presenter-console.js';
import { renderAiChatView } from './components/ai-chat.js';
import { renderAnalyticsView } from './components/analytics-view.js';
import { renderVoiceView } from './components/voice-settings.js';
import { renderSettingsView } from './components/settings-view.js';
import { renderHelpCenterView } from './components/help-center.js';

const state = {
  user: null,
  theme: localStorage.getItem(STORAGE_KEYS.THEME) || 'dark',
  currentPage: 'dashboardPage',
  presentations: [],
  loadingLibrary: true,
  filter: { search: '', fileType: 'all', category: 'all', favouritesOnly: false, sortBy: 'lastOpened' },
  activeDeckMeta: null,
  extractedDeck: null,
  customNotesMap: {},
  aiSlideNumber: 1,
  aiMessages: [],
  aiSending: false,
  aiStatus: { configured: false, activeProvider: 'gemini', activeModel: 'gemini-4-hydrogen' },
  sessions: [],
  selectedReportId: null,
  aiRecommendations: {},
  accountSetupMode: false,
  remoteHostSession: null,
  remoteEventSource: null,
};

const welcomeScreen = document.querySelector('#welcomeScreen');
const dashboardScreen = document.querySelector('#dashboardScreen');
const sidebarEl = document.querySelector('#sidebar');
const consoleMount = document.querySelector('#presenterConsoleMount');
const hiddenFileInput = document.querySelector('#quickHiddenFileInput');

const aiAssistant = createAiAssistant();
const analyticsTracker = createAnalyticsTracker();

const laserCtrl = createLaserController(laserState => {
  presentationMgr.sendLaser(laserState);
  presenterConsole.updateTools({ laser: laserState });
});

const annotationCtrl = createAnnotationController(annState => {
  presentationMgr.sendAnnotation(annState);
  presenterConsole.updateTools({ annotation: annState });
});

const spotlightCtrl = createSpotlightController(spotState => {
  presentationMgr.sendSpotlight(spotState);
  presenterConsole.updateTools({ spotlight: spotState });
});

const presenterConsole = createPresenterConsoleView(consoleMount, {
  onEnd: () => presentationMgr.endPresentation(true),
  onOpenRemote: () => openRemotePairingModal(),
  onToggleTimer: () => presentationMgr.toggleTimerPause(),
  onTargetMinutes: mins => presentationMgr.setTargetMinutes(mins),
  onPrev: () => presentationMgr.previousSlide(),
  onNext: () => presentationMgr.nextSlide(),
  onGoToSlide: slideNum => presentationMgr.goToSlide(slideNum),
  onZoom: factor => presentationMgr.zoomBy(factor),
  onZoomReset: () => presentationMgr.resetZoom(),
  onPan: (x, y) => presentationMgr.panBy(x, y),
  onToggleLaser: () => {
    if (annotationCtrl.getState(1).active) annotationCtrl.toggle(false, presentationMgr.getState().current);
    laserCtrl.toggle();
  },
  onLaserSize: size => laserCtrl.setSize(size),
  onLaserMove: (x, y) => laserCtrl.move(x, y),
  onLaserHide: () => laserCtrl.hide(),
  onTogglePen: () => {
    if (laserCtrl.getState().active) laserCtrl.toggle(false);
    annotationCtrl.toggle(undefined, presentationMgr.getState().current);
  },
  onPenTool: tool => annotationCtrl.setTool(tool, presentationMgr.getState().current),
  onPenColor: color => annotationCtrl.setColor(color, presentationMgr.getState().current),
  onPenDown: (slide, x, y) => annotationCtrl.beginStroke(slide, x, y),
  onPenMove: (slide, x, y) => annotationCtrl.extendStroke(slide, x, y),
  onPenUp: slide => annotationCtrl.endStroke(slide),
  onPenUndo: slide => annotationCtrl.undo(slide),
  onPenClear: slide => annotationCtrl.clearSlide(slide),
  onToggleSpotlight: () => spotlightCtrl.toggle(),
  onSpotlightMove: (x, y) => spotlightCtrl.move(x, y),
  onSpotlightRadius: r => spotlightCtrl.setRadius(r),
  onTogglePause: () => presentationMgr.setPaused(!presentationMgr.getState().paused),
  onSaveNotes: async (slideNum, text) => {
    if (!state.activeDeckMeta || !state.user) return;
    state.customNotesMap[slideNum] = text;
    await databaseService.saveSpeakerNotes(state.activeDeckMeta.id, state.customNotesMap, state.user.id);
    showToast(`Saved speaker notes for slide ${slideNum}.`, { type: 'success' });
  },
  onGenerateNotes: async slideNum => {
    await generateNotesForSlide(slideNum);
  },
  onReadNotes: text => {
    if (!text?.trim()) {
      showToast('No speaker notes to read on this slide.', { type: 'warning' });
      return;
    }
    speakText(text, { lang: voiceCtrl.getState().language });
  },
  onQuickAi: async mode => {
    await runInlinePresenterAi(mode);
  },
  onToggleVoice: () => voiceCtrl.toggle(),
  onVoiceLangChange: lang => voiceCtrl.setLanguage(lang),
  onVoiceTtsChange: flag => voiceCtrl.setTtsEnabled(flag),
});

const presentationMgr = createPresentationManager({
  onStateChange: slideState => {
    state.aiSlideNumber = slideState.current;
    analyticsTracker.recordSlideVisit(slideState.current, slideState.total);
    presenterConsole.updateSlideState(slideState, state.customNotesMap);
    annotationCtrl.syncSlide(slideState.current);
    pushRemoteState(slideState, presentationMgr.getTimers());
  },
  onPausedChange: paused => {
    presenterConsole.updateSlideState({ ...presentationMgr.getState(), paused }, state.customNotesMap);
    pushRemoteState(presentationMgr.getState(), presentationMgr.getTimers());
  },
  onFindResult: res => {
    const msg = res.found
      ? `Found “${res.query}” on slide ${res.current}.`
      : `No slide matched “${res.query}”.`;
    showToast(msg, { type: res.found ? 'success' : 'warning' });
  },
  onTimerTick: timers => {
    presenterConsole.updateTimers(timers);
    pushRemoteState(presentationMgr.getState(), timers);
  },
  onTimeWarning: msg => showToast(msg, { type: 'warning', duration: 5000 }),
  onScreenInfo: msg => presenterConsole.setScreenTip(msg),
  onError: msg => showToast(msg, { type: 'error' }),
  onClosed: async summary => {
    voiceCtrl.stop();
    stopSpeaking();
    closeRemoteSession();
    consoleMount.classList.add('hidden');
    const savedSession = await analyticsTracker.finishSession(summary?.totalElapsedSec);
    if (savedSession && state.user) {
      state.sessions = await databaseService.listAnalyticsSessions(state.user.id);
      state.selectedReportId = savedSession.id;
      showToast(`Session recorded (${savedSession.slidesCovered} slides covered).`, { type: 'success' });
    }
    renderActivePage();
  },
});

const voiceCtrl = createVoiceController({
  getContext: () => ({
    currentSlide: presentationMgr.getState().current || state.aiSlideNumber,
    totalSlides: presentationMgr.getState().total || state.extractedDeck?.totalSlides || 1,
    isPaused: presentationMgr.getState().paused,
  }),
  onStatusChange: voiceState => {
    presenterConsole.updateVoice(voiceState);
    if (state.currentPage === 'voicePage') renderActivePage();
  },
  onCommandRecorded: ({ success }) => {
    analyticsTracker.recordVoiceCommand(success);
  },
  onExecuteAction: async action => {
    if (action.type === 'SLIDEPILOT_START_PRESENT') {
      if (!presentationMgr.isPresenting() && state.presentations[0]) {
        await launchPresentation(state.activeDeckMeta?.id || state.presentations[0].id);
      }
      return;
    }
    if (action.type === 'SLIDEPILOT_END_PRESENT') {
      if (presentationMgr.isPresenting()) presentationMgr.endPresentation(true);
      return;
    }
    if (action.type === 'SLIDEPILOT_AI_COMMAND') {
      if (presentationMgr.isPresenting()) {
        await runInlinePresenterAi(action.mode, action.prompt);
      } else {
        openPage('aiPage');
        await handleAiPrompt(action.prompt, action.mode, action.mode === 'diagram');
      }
      return;
    }
    presentationMgr.sendAction(action);
  },
});

// --- Theme & Auth ---
function applyTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.body.classList.toggle('light', state.theme === 'light');
  localStorage.setItem(STORAGE_KEYS.THEME, state.theme);
  document.querySelector('#setLightTheme')?.setAttribute('aria-pressed', String(state.theme === 'light'));
  document.querySelector('#setDarkTheme')?.setAttribute('aria-pressed', String(state.theme === 'dark'));
}

function updateWelcomeAuthUI() {
  const loginBtn = document.querySelector('#showLogin');
  const signUpBtn = document.querySelector('#showSignUp');
  const enterBtn = document.querySelector('#enterDashboard');
  const secondaryBtn = document.querySelector('#welcomeQuickUpload');
  if (state.user) {
    if (loginBtn) loginBtn.textContent = 'Switch account';
    if (signUpBtn) signUpBtn.classList.add('hidden');
    if (enterBtn) enterBtn.textContent = `Open workspace (${state.user.name}) →`;
    if (secondaryBtn) secondaryBtn.textContent = 'Sign out';
  } else {
    if (loginBtn) loginBtn.textContent = 'Log in';
    if (signUpBtn) signUpBtn.classList.remove('hidden');
    if (enterBtn) enterBtn.textContent = 'Log in to continue →';
    if (secondaryBtn) secondaryBtn.textContent = 'Create account';
  }
}

function showDashboard() {
  if (!state.user) {
    openLoginModal({
      setup: false,
      statusMessage: 'Please log in or sign up with Supabase to access SlidePilot AI.',
    });
    return;
  }
  welcomeScreen.classList.add('hidden');
  dashboardScreen.classList.remove('hidden');
  window.scrollTo(0, 0);
}

function showWelcome() {
  dashboardScreen.classList.add('hidden');
  welcomeScreen.classList.remove('hidden');
  updateWelcomeAuthUI();
  window.scrollTo(0, 0);
}

function openPage(pageId) {
  if (!state.user) {
    showWelcome();
    openLoginModal({ setup: false });
    return;
  }
  state.currentPage = pageId;
  document.querySelectorAll('.page-view').forEach(el => {
    el.classList.toggle('active', el.id === pageId);
  });
  setActiveNav(sidebarEl, pageId);
  renderActivePage();
}

async function handleSignOut() {
  if (presentationMgr.isPresenting()) {
    presentationMgr.endPresentation(true);
  }
  voiceCtrl.stop();
  stopSpeaking();
  await authService.signOut();
  state.user = null;
  state.presentations = [];
  state.sessions = [];
  state.activeDeckMeta = null;
  state.extractedDeck = null;
  state.customNotesMap = {};
  state.aiMessages = [];
  state.aiRecommendations = {};
  state.filter.search = '';
  const searchEl = document.querySelector('#globalSearchInput');
  if (searchEl) searchEl.value = '';
  consoleMount.classList.add('hidden');
  sidebarEl.innerHTML = '';
  showWelcome();
  showToast('Signed out.');
}

async function refreshLibrary() {
  if (!state.user) return;
  state.loadingLibrary = true;
  if (state.currentPage === 'presentationsPage' || state.currentPage === 'recentPage') {
    renderActivePage();
  }
  state.presentations = await fileManager.list(state.user.id, state.filter);
  state.loadingLibrary = false;
  renderActivePage();
}

async function selectDeckContext(deckId) {
  if (!deckId || !state.user) return null;
  const loaded = await fileManager.loadPlayableFile(state.user.id, deckId);
  if (!loaded) {
    showToast('Could not locate this presentation file in Supabase Storage.', { type: 'error' });
    return null;
  }
  state.activeDeckMeta = loaded.metadata;
  state.extractedDeck = await extractPresentationDeck(loaded.file);
  if (state.extractedDeck.totalSlides && !loaded.metadata.slideCount) {
    await fileManager.updateSlideCount(state.user.id, deckId, state.extractedDeck.totalSlides);
  }
  const savedNotes = await databaseService.getSpeakerNotes(deckId, state.user.id);
  state.customNotesMap = savedNotes?.notesBySlide || {};
  state.aiSlideNumber = 1;
  state.aiMessages = await aiAssistant.loadMessages(deckId, state.user.id);
  return loaded;
}

async function handleFileUpload(file, category = 'General') {
  if (!state.user) return null;
  try {
    showToast(`Importing ${file.name}…`);
    const meta = await fileManager.uploadFile(state.user.id, file, { category });
    const extracted = await extractPresentationDeck(file);
    await fileManager.updateSlideCount(state.user.id, meta.id, extracted.totalSlides);
    state.activeDeckMeta = { ...meta, slideCount: extracted.totalSlides };
    state.extractedDeck = extracted;
    state.customNotesMap = {};
    state.aiSlideNumber = 1;
    state.aiMessages = [];
    await refreshLibrary();
    showToast(`Imported “${meta.name}” (${extracted.totalSlides} slides).`, { type: 'success' });
    return meta.id;
  } catch (err) {
    showToast(err.message || 'Could not import this file.', { type: 'error' });
    return null;
  }
}

async function launchPresentation(deckId) {
  if (!state.user) return;
  try {
    const loaded = await selectDeckContext(deckId);
    if (!loaded) return;

    consoleMount.classList.remove('hidden');
    presenterConsole.mount(state.activeDeckMeta, state.extractedDeck);
    presenterConsole.updateVoice(voiceCtrl.getState());
    presenterConsole.updateTools({
      laser: laserCtrl.getState(),
      annotation: annotationCtrl.getState(1),
      spotlight: spotlightCtrl.getState(),
    });

    analyticsTracker.startSession({
      ownerId: state.user.id,
      presentationId: state.activeDeckMeta.id,
      presentationName: state.activeDeckMeta.name,
      totalSlides: state.extractedDeck.totalSlides,
    });

    await presentationMgr.startPresentation(loaded.file, state.activeDeckMeta.id);
    consoleMount.scrollIntoView({ behavior: 'smooth', block: 'start' });
    refreshLibrary();
  } catch (err) {
    showToast(err.message || 'Could not start presentation.', { type: 'error' });
  }
}

async function generateNotesForSlide(slideNum) {
  if (!state.extractedDeck) return;
  const slide = state.extractedDeck.slides[slideNum - 1];
  const nextSlide = state.extractedDeck.slides[slideNum] || null;
  presenterConsole.setNotesValue('Generating AI speaker notes…');
  try {
    const notes = await aiService.generateSpeakerNotes({
      presentationName: state.activeDeckMeta?.name,
      slide,
      nextSlide,
    });
    state.customNotesMap[slideNum] = notes;
    presenterConsole.setNotesValue(notes);
    await databaseService.saveSpeakerNotes(state.activeDeckMeta.id, state.customNotesMap, state.user.id);
    showToast('AI speaker notes generated and saved.', { type: 'success' });
  } catch (err) {
    presenterConsole.setNotesValue(state.customNotesMap[slideNum] ?? slide?.notes ?? '');
    showToast(err.message || 'Could not generate AI notes.', { type: 'error' });
  }
}

async function runInlinePresenterAi(mode, customPrompt = null) {
  const slideNum = presentationMgr.getState().current || 1;
  const promptMap = {
    explain: 'Explain the current slide in clear, simple language.',
    summarize: 'Summarize this slide in 2 concise bullet points.',
    keypoints: 'List the key takeaways from this slide.',
    diagram: 'Explain the diagram, chart, or visual structure on this slide.',
    delivery: 'Suggest how I should explain this slide and transition to the next one.',
  };
  const prompt = customPrompt || promptMap[mode] || promptMap.explain;
  presenterConsole.setAiSnippet('<em>Asking SlidePilot AI…</em>', true);
  try {
    const updated = await aiAssistant.ask({
      ownerId: state.user?.id,
      presentationId: state.activeDeckMeta?.id,
      deckMeta: state.activeDeckMeta,
      extractedDeck: state.extractedDeck,
      currentSlideNumber: slideNum,
      customNotesMap: state.customNotesMap,
      prompt,
      mode,
      history: state.aiMessages,
      includeVisual: mode === 'diagram',
      onStreamUpdate: msgs => {
        const last = msgs[msgs.length - 1];
        if (last?.role === 'assistant') {
          presenterConsole.setAiSnippet(`<div class="ai-markdown">${renderSafeMarkdown(last.content || 'Thinking…')}</div>`, true);
        }
      },
    });
    state.aiMessages = updated;
  } catch (err) {
    presenterConsole.setAiSnippet(`<span style="color:var(--amber);">${escapeHtml(err.message)}</span>`, true);
  }
}

async function handleAiPrompt(prompt, mode = 'chat', includeVisual = false) {
  if (!state.activeDeckMeta || state.aiSending) return;
  state.aiSending = true;
  renderActivePage();
  try {
    state.aiMessages = await aiAssistant.ask({
      ownerId: state.user?.id,
      presentationId: state.activeDeckMeta.id,
      deckMeta: state.activeDeckMeta,
      extractedDeck: state.extractedDeck,
      currentSlideNumber: state.aiSlideNumber,
      customNotesMap: state.customNotesMap,
      prompt,
      mode,
      history: state.aiMessages,
      includeVisual,
      onStreamUpdate: msgs => {
        state.aiMessages = msgs;
        renderActivePage();
      },
    });
  } catch (err) {
    showToast(err.message || 'AI Assistant error.', { type: 'error' });
  } finally {
    state.aiSending = false;
    renderActivePage();
  }
}

// --- Mobile Remote Pairing & Sync ---
async function openRemotePairingModal() {
  try {
    const res = await fetch('/api/remote/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: {
          ...presentationMgr.getState(),
          totalElapsedSec: presentationMgr.getTimers().totalElapsedSec,
        },
      }),
    });
    if (!res.ok) throw new Error('Remote session endpoint unavailable.');
    const session = await res.json();
    closeRemoteSession();
    state.remoteHostSession = session;

    const evtSource = new EventSource(
      `/api/remote/events?sessionId=${encodeURIComponent(session.sessionId)}&token=${encodeURIComponent(session.hostToken)}`
    );
    evtSource.onmessage = event => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'command' && msg.command) {
          if (msg.command.type === 'SLIDEPILOT_LASER') {
            presentationMgr.sendLaser({ ...msg.command, pxSize: 16 });
            presenterConsole.updateTools({ laser: { ...msg.command, pxSize: 16 } });
          } else {
            presentationMgr.sendAction(msg.command);
          }
        }
      } catch {}
    };
    state.remoteEventSource = evtSource;

    const remoteUrl = `${window.location.origin}/remote.html?code=${session.pairingCode}`;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-dialog">
        <div class="modal-header">
          <h3>Mobile Remote Controller</h3>
          <button class="btn btn-ghost btn-icon" type="button" data-close>×</button>
        </div>
        <p style="color:var(--text-secondary);font-size:13px;margin:0 0 12px;">
          Open <code>/remote.html</code> on your phone or in another tab and enter this 6-digit pairing code:
        </p>
        <div style="text-align:center;padding:16px;border-radius:14px;background:var(--surface-2);border:1px solid var(--border-strong);font-family:var(--font-mono);font-size:30px;font-weight:800;letter-spacing:0.18em;">
          ${escapeHtml(session.pairingCode)}
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;align-items:center;">
          <input class="input" type="text" readonly value="${escapeHtml(remoteUrl)}" />
          <button class="btn btn-sm" type="button" data-copy-url>Copy</button>
          <a class="btn btn-primary btn-sm" href="${escapeHtml(remoteUrl)}" target="_blank" rel="noopener">Open</a>
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary" type="button" data-close>Done</button>
        </div>
      </div>
    `;
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    backdrop.querySelector('[data-copy-url]').addEventListener('click', async () => {
      await navigator.clipboard?.writeText(remoteUrl).catch(() => {});
      showToast('Remote URL copied.', { type: 'success' });
    });
    document.body.appendChild(backdrop);
  } catch (err) {
    showToast(err.message || 'Start the API server (npm run dev) to pair a mobile remote.', { type: 'warning' });
  }
}

async function pushRemoteState(slideState, timers) {
  const session = state.remoteHostSession;
  if (!session) return;
  try {
    await fetch('/api/remote/state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.hostToken}`,
      },
      body: JSON.stringify({
        sessionId: session.sessionId,
        state: {
          current: slideState.current,
          total: slideState.total,
          title: slideState.title,
          paused: slideState.paused,
          totalElapsedSec: timers?.totalElapsedSec || 0,
        },
      }),
    });
  } catch {}
}

function closeRemoteSession() {
  state.remoteEventSource?.close?.();
  state.remoteEventSource = null;
  state.remoteHostSession = null;
}

// --- Render Active View ---
function renderActivePage() {
  const container = document.getElementById(state.currentPage);
  if (!container) return;

  if (state.currentPage === 'dashboardPage') {
    const analyticsSummary = aggregateAnalytics(state.sessions, state.presentations.length);
    renderDashboardView(container, {
      user: state.user,
      presentations: state.presentations,
      analyticsSummary,
      onNavigate: page => openPage(page),
      onUploadClick: () => hiddenFileInput.click(),
      onSelectPresentation: async id => {
        await selectDeckContext(id);
        openPage('presentationsPage');
      },
      onPresentImmediately: id => launchPresentation(id),
      onOpenAiForDeck: async id => {
        await selectDeckContext(id);
        openPage('aiPage');
      },
    });
    return;
  }

  if (state.currentPage === 'presentationsPage' || state.currentPage === 'recentPage') {
    const isRecent = state.currentPage === 'recentPage';
    const items = isRecent ? state.presentations.slice(0, 12) : state.presentations;
    renderLibraryView(container, {
      title: isRecent ? 'Recent Files' : 'My Presentations',
      subtitle: isRecent
        ? 'Quickly pick up recently opened PowerPoint and PDF presentations.'
        : 'Upload, organize categories, favourite, rename, duplicate, and present decks.',
      showUpload: !isRecent,
      presentations: items,
      activeDeckId: state.activeDeckMeta?.id,
      filterState: state.filter,
      loading: state.loadingLibrary,
      onFilterChange: nextFilter => {
        state.filter = nextFilter;
        refreshLibrary();
      },
      onFileSelected: (file, category) => handleFileUpload(file, category),
      onPresent: id => launchPresentation(id),
      onSelectForConsole: async id => {
        await selectDeckContext(id);
        showToast(`Selected “${state.activeDeckMeta?.name}”. Click Present ▶ or open AI Copilot.`);
        renderActivePage();
      },
      onOpenAi: async id => {
        await selectDeckContext(id);
        openPage('aiPage');
      },
      onToggleFavourite: async id => {
        await fileManager.toggleFavourite(state.user.id, id);
        await refreshLibrary();
      },
      onRename: async id => {
        const deck = state.presentations.find(d => d.id === id);
        if (!deck) return;
        const result = await showPromptModal({
          title: 'Rename Presentation',
          label: 'Presentation name',
          initialValue: deck.name,
          selectOptions: PRESENTATION_CATEGORIES,
          initialSelect: deck.category || 'General',
          confirmText: 'Save changes',
        });
        if (!result?.value) return;
        await fileManager.rename(state.user.id, id, result.value, result.category);
        await refreshLibrary();
        showToast('Presentation updated.', { type: 'success' });
      },
      onDuplicate: async id => {
        await fileManager.duplicate(state.user.id, id);
        await refreshLibrary();
        showToast('Presentation duplicated.', { type: 'success' });
      },
      onDelete: async id => {
        const deck = state.presentations.find(d => d.id === id);
        if (!deck) return;
        const confirmed = await showConfirmModal({
          title: 'Delete presentation?',
          message: `Remove “${deck.name}” and its saved notes & AI chat history? This cannot be undone.`,
          confirmText: 'Delete',
          danger: true,
        });
        if (!confirmed) return;
        await fileManager.remove(state.user.id, id);
        if (state.activeDeckMeta?.id === id) {
          state.activeDeckMeta = null;
          state.extractedDeck = null;
          state.aiMessages = [];
        }
        await refreshLibrary();
        showToast('Presentation deleted.', { type: 'success' });
      },
    });
    return;
  }

  if (state.currentPage === 'aiPage') {
    renderAiChatView(container, {
      presentations: state.presentations,
      activeDeckMeta: state.activeDeckMeta,
      extractedDeck: state.extractedDeck,
      currentSlide: state.aiSlideNumber,
      messages: state.aiMessages,
      aiStatus: state.aiStatus,
      isSending: state.aiSending,
      onSelectDeck: async id => {
        await selectDeckContext(id);
        renderActivePage();
      },
      onChangeSlide: num => {
        state.aiSlideNumber = num;
        renderActivePage();
      },
      onSendPrompt: (prompt, mode, includeVisual) => handleAiPrompt(prompt, mode, includeVisual),
      onClearChat: async () => {
        if (!state.activeDeckMeta || !state.user) return;
        await aiAssistant.clearMessages(state.activeDeckMeta.id, state.user.id);
        state.aiMessages = [];
        renderActivePage();
      },
      onCopyText: async text => {
        await navigator.clipboard?.writeText(text).catch(() => {});
        showToast('Copied AI response to clipboard.', { type: 'success' });
      },
    });
    return;
  }

  if (state.currentPage === 'analyticsPage') {
    renderAnalyticsView(container, {
      sessions: state.sessions,
      totalDecks: state.presentations.length,
      selectedSessionId: state.selectedReportId,
      aiRecommendations: state.aiRecommendations,
      onSelectSession: id => {
        state.selectedReportId = id;
        renderActivePage();
      },
      onGenerateAiReport: async report => {
        try {
          showToast('Generating AI coaching insights…');
          const recs = await aiService.generateAnalyticsRecommendations(report);
          state.aiRecommendations[report.id] = recs;
          renderActivePage();
        } catch (err) {
          showToast(err.message || 'Could not generate AI insights.', { type: 'warning' });
        }
      },
    });
    return;
  }

  if (state.currentPage === 'voicePage') {
    renderVoiceView(container, {
      voiceState: voiceCtrl.getState(),
      onToggleVoice: () => voiceCtrl.toggle(),
      onLanguageChange: lang => {
        voiceCtrl.setLanguage(lang);
        if (state.user) {
          databaseService.updateProfile(state.user.id, { preferredVoiceLang: lang }).catch(() => {});
        }
      },
      onTtsChange: flag => voiceCtrl.setTtsEnabled(flag),
      onWakeGateChange: flag => voiceCtrl.setWakeGateEnabled(flag),
    });
    return;
  }

  if (state.currentPage === 'settingsPage') {
    renderSettingsView(container, {
      theme: state.theme,
      supabaseConfigured: authService.isConfigured(),
      storageBucket: storageService.getBucket(),
      user: state.user,
      aiStatus: state.aiStatus,
      onThemeChange: applyTheme,
      onOpenAuthModal: () => {
        showWelcome();
        openLoginModal({ setup: false });
      },
      onSignOut: handleSignOut,
    });
    return;
  }

  if (state.currentPage === 'helpPage') {
    renderHelpCenterView(container);
  }
}

// --- Auth Modal Wiring ---
const loginPanel = document.querySelector('#loginPanel');
function setAuthMode(setup) {
  state.accountSetupMode = setup;
  document.querySelector('#loginTitle').textContent = setup ? 'Create account' : 'Log in';
  document.querySelector('#loginSubmit').textContent = setup ? 'Create account →' : 'Log in →';
  document.querySelector('#loginModeToggle').textContent = setup ? 'Already have an account? Log in' : 'Sign up with email';
  document.querySelector('#loginNameField').classList.toggle('hidden', !setup);
  document.querySelector('#loginName').required = setup;
  document.querySelector('#loginStatus').textContent = '';
}
function openLoginModal({ setup = false, statusMessage = '' } = {}) {
  setAuthMode(setup);
  if (!authService.isConfigured()) {
    document.querySelector('#loginStatus').textContent =
      'Supabase backend is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.';
  } else if (statusMessage) {
    document.querySelector('#loginStatus').textContent = statusMessage;
  }
  loginPanel.classList.remove('hidden');
  (setup ? document.querySelector('#loginName') : document.querySelector('#loginEmail')).focus();
}

document.querySelector('#showLogin').addEventListener('click', () => openLoginModal({ setup: false }));
document.querySelector('#showSignUp')?.addEventListener('click', () => openLoginModal({ setup: true }));
document.querySelector('#closeLogin').addEventListener('click', () => loginPanel.classList.add('hidden'));
loginPanel.addEventListener('click', e => { if (e.target === loginPanel) loginPanel.classList.add('hidden'); });
document.querySelector('#loginModeToggle').addEventListener('click', () => setAuthMode(!state.accountSetupMode));

document.querySelector('#googleSignIn').addEventListener('click', async () => {
  const statusEl = document.querySelector('#loginStatus');
  try {
    await authService.signInWithGoogle();
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.querySelector('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const statusEl = document.querySelector('#loginStatus');
  const name = document.querySelector('#loginName').value.trim();
  const email = document.querySelector('#loginEmail').value.trim();
  const password = document.querySelector('#loginPassword').value;
  statusEl.textContent = 'Authenticating with Supabase…';
  try {
    if (state.accountSetupMode) {
      const result = await authService.signUp({ name, email, password });
      if (result.needsEmailConfirmation) {
        document.querySelector('#loginPassword').value = '';
        setAuthMode(false);
        statusEl.textContent = 'Account created! Please confirm your email address, then log in.';
        showToast('Verification email sent. Confirm your email to log in.', { type: 'success' });
        return;
      }
    } else {
      await authService.signIn({ email, password });
    }
    state.user = await authService.getCurrentUser();
    if (!state.user) throw new Error('Could not establish Supabase user session.');
    document.querySelector('#loginPassword').value = '';
    loginPanel.classList.add('hidden');
    await loadAuthenticatedWorkspace();
    showDashboard();
    showToast(`Welcome, ${state.user.name}!`, { type: 'success' });
  } catch (err) {
    statusEl.textContent = err.message || 'Authentication failed.';
  }
});

// --- Global Controls & Shortcuts ---
document.querySelector('#enterDashboard').addEventListener('click', () => {
  if (state.user) showDashboard();
  else openLoginModal({ setup: false, statusMessage: 'Log in or sign up with Supabase to access your workspace.' });
});
document.querySelector('#welcomeQuickUpload').addEventListener('click', () => {
  if (state.user) handleSignOut();
  else openLoginModal({ setup: true });
});
document.querySelector('#welcomeTheme').addEventListener('click', () => applyTheme(state.theme === 'light' ? 'dark' : 'light'));
document.querySelector('#setLightTheme').addEventListener('click', () => applyTheme('light'));
document.querySelector('#setDarkTheme').addEventListener('click', () => applyTheme('dark'));
document.querySelector('#mobileMenuBtn').addEventListener('click', () => sidebarEl.classList.toggle('open'));

hiddenFileInput.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !state.user) return;
  await handleFileUpload(file);
  openPage('presentationsPage');
});

document.querySelector('#globalSearchInput').addEventListener('input', e => {
  if (!state.user) return;
  state.filter.search = e.target.value;
  if (state.currentPage !== 'presentationsPage' && state.currentPage !== 'recentPage') {
    openPage('presentationsPage');
  }
  refreshLibrary();
});

window.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    loginPanel.classList.add('hidden');
    sidebarEl.classList.remove('open');
  }

  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!presentationMgr.isPresenting()) return;

  const key = event.key.toLowerCase();
  if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
    event.preventDefault();
    presentationMgr.nextSlide();
  } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    presentationMgr.previousSlide();
  } else if (event.key === '+' || event.key === '=') {
    presentationMgr.zoomBy(1.25);
  } else if (event.key === '-') {
    presentationMgr.zoomBy(0.8);
  } else if (event.key === '0') {
    presentationMgr.resetZoom();
  } else if (key === 'l') {
    laserCtrl.toggle();
  } else if (key === 'd') {
    annotationCtrl.toggle(undefined, presentationMgr.getState().current);
  } else if (key === 's') {
    spotlightCtrl.toggle();
  } else if (key === 'p') {
    presentationMgr.setPaused(!presentationMgr.getState().paused);
  } else if (key === 'g') {
    presenterConsole.toggleOverviewExternal();
  }
});

async function loadAuthenticatedWorkspace() {
  if (!state.user) return;
  document.querySelector('#topModeText').textContent = 'Supabase Cloud';
  renderSidebar(sidebarEl, {
    user: state.user,
    onNavigate: pageId => openPage(pageId),
    onBackHome: showWelcome,
    onSignOut: handleSignOut,
  });

  state.selectedReportId = null;
  state.activeDeckMeta = null;
  state.extractedDeck = null;
  state.customNotesMap = {};
  state.aiMessages = [];

  const [aiStatus, sessions, decks, profile] = await Promise.all([
    aiService.getStatus(),
    databaseService.listAnalyticsSessions(state.user.id).catch(() => []),
    fileManager.list(state.user.id, state.filter).catch(() => []),
    databaseService.getProfile(state.user.id).catch(() => null),
  ]);

  if (profile?.preferred_voice_lang) {
    voiceCtrl.setLanguage(profile.preferred_voice_lang);
  }
  if (profile?.full_name) {
    state.user.name = profile.full_name;
    updateSidebarUser(sidebarEl, state.user);
  }

  state.aiStatus = aiStatus;
  state.sessions = sessions;
  state.presentations = decks;
  state.loadingLibrary = false;

  if (decks[0]) {
    await selectDeckContext(decks[0].id).catch(() => {});
  }
  updateWelcomeAuthUI();
  renderActivePage();
}

// --- Bootstrap ---
let authInitialized = false;

async function init() {
  applyTheme(state.theme);
  authService.onAuthStateChange(async (event, nextUser) => {
    if (!authInitialized) return;
    if (event === 'SIGNED_OUT') {
      if (state.user) {
        state.user = null;
        state.presentations = [];
        state.sessions = [];
        state.activeDeckMeta = null;
        state.extractedDeck = null;
        state.customNotesMap = {};
        state.aiMessages = [];
        consoleMount.classList.add('hidden');
        sidebarEl.innerHTML = '';
        showWelcome();
      }
      return;
    }
    if (event === 'SIGNED_IN' && nextUser && !state.user) {
      state.user = nextUser;
      loginPanel.classList.add('hidden');
      await loadAuthenticatedWorkspace();
      showDashboard();
    }
  });

  state.user = await authService.getCurrentUser().catch(() => null);
  authInitialized = true;
  updateWelcomeAuthUI();

  if (state.user) {
    await loadAuthenticatedWorkspace();
    showDashboard();
  } else {
    showWelcome();
    if (!authService.isConfigured()) {
      showToast('Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env to enable Supabase.', { type: 'warning', duration: 6000 });
    }
  }
}

init();
