import { PRESENTATION_CATEGORIES } from './utils/constants.js';
import { escapeHtml, renderSafeMarkdown } from './utils/helpers.js';
import { databaseService } from './services/database-service.js';
import { storageService, getStorageMode, setStorageMode } from './services/storage-service.js';
import { authService } from './services/auth-service.js';
import { preferencesService } from './services/preferences-service.js';
import { getSupabaseClient } from './services/supabase-client.js';
import { extractPresentationDeck } from './services/presentation-service.js';
import { aiService } from './services/ai-service.js';
import { speakText, stopSpeaking } from './services/speech-service.js';
import { createConversationManager } from './services/nlu/conversation-manager.js';
import { createNluEngine } from './services/nlu/nlu-engine.js';
import { createId } from './utils/helpers.js';
import { fileManager } from './modules/file-manager.js';
import { createPresentationManager } from './modules/presentation-manager.js';
import { createVoiceController } from './modules/voice-controller.js';
import { createAiAssistant } from './modules/ai-assistant.js';
import { aggregateAnalytics, createAnalyticsTracker, formatAnalyticsCsv } from './modules/analytics.js';
import { showToast } from './components/toast.js';
import { showConfirmModal, showPromptModal } from './components/modal.js';
import { renderSidebar, setActiveNav, updateSidebarUser } from './components/sidebar.js';
import { renderDashboardView } from './components/dashboard.js';

function isLocalHostOrigin(hostname = window.location.hostname) {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  );
}

function safeNormalizeRemoteOrigin(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  try {
    return new URL(input).origin;
  } catch {
    return input.replace(/\/+$/, '');
  }
}

const CONFIGURED_REMOTE_BACKEND = (() => {
  try {
    const stored = safeNormalizeRemoteOrigin(localStorage.getItem('slidepilot-remote-backend'));
    if (stored) return stored;
    const envUrl = safeNormalizeRemoteOrigin(import.meta.env?.VITE_REMOTE_PUBLIC_URL);
    if (envUrl) return envUrl;
    if (window.location.hostname.endsWith('.vercel.app')) {
      return 'https://slidepilot-ai.onrender.com';
    }
    return '';
  } catch {
    return '';
  }
})();

const INITIAL_REMOTE_MODE = (() => {
  if (!isLocalHostOrigin()) return 'internet';
  try {
    if (localStorage.getItem('slidepilot-remote-mode') === 'internet' && CONFIGURED_REMOTE_BACKEND) {
      return 'internet';
    }
  } catch {}
  return 'local';
})();

const state = {
  user: null,
  preferences: preferencesService.getAllPreferences(),
  storageMode: getStorageMode(),
  currentPage: 'dashboardPage',
  presentations: [],
  loadingLibrary: true,
  cloudSyncError: '',
  filter: { search: '', fileType: 'all', category: 'all', favouritesOnly: false, sortBy: 'lastOpened' },
  activeDeckMeta: null,
  extractedDeck: null,
  customNotesMap: {},
  aiSlideNumber: 1,
  aiMessages: [],
  aiSending: false,
  aiError: '',
  aiStatus: { configured: false, activeProvider: 'ollama', activeModel: 'llama3.2', priority: [] },
  sessions: [],
  rehearsals: [],
  storageUsage: { deckCount: 0, totalBytes: 0 },
  selectedReportId: null,
  aiRecommendations: {},
  accountSetupMode: false,
  nluDebugMode: false,
  lastNluDebug: null,
  previewZoom: 1,
  remoteHostSession: null,
  remoteTransport: null,
  remoteModal: null,
  remoteInternetOrigin: CONFIGURED_REMOTE_BACKEND,
  remoteBackendOrigin: INITIAL_REMOTE_MODE === 'internet' && CONFIGURED_REMOTE_BACKEND
    ? CONFIGURED_REMOTE_BACKEND
    : window.location.origin,
  remoteConnectionMode: INITIAL_REMOTE_MODE,
  rehearsalSnapshot: null,
  rehearsalMicListening: false,
  rehearsalLastReport: null,
};

const welcomeScreen = document.querySelector('#welcomeScreen');
const dashboardScreen = document.querySelector('#dashboardScreen');
const sidebarEl = document.querySelector('#sidebar');
const consoleMount = document.querySelector('#presenterConsoleMount');
const hiddenFileInput = document.querySelector('#quickHiddenFileInput');

const aiAssistant = createAiAssistant();
const analyticsTracker = createAnalyticsTracker();
const nluConversation = createConversationManager({ maxMessages: 16, storageKey: 'slidepilot-nlu-memory' });

// Lazy-loaded presenter & rehearsal controllers (keeps initial dashboard bundle lean)
let presenterConsole = null;
let laserCtrl = null;
let annotationCtrl = null;
let spotlightCtrl = null;
let rehearsalMgr = null;
let rehearsalTimer = null;
let rehearsalRecognition = null;

async function ensureToolsLoaded() {
  if (laserCtrl && annotationCtrl && spotlightCtrl) return;
  const [{ createLaserController }, { createAnnotationController }, { createSpotlightController }] = await Promise.all([
    import('./modules/laser-pointer.js'),
    import('./modules/annotations.js'),
    import('./modules/spotlight.js'),
  ]);

  if (!laserCtrl) {
    laserCtrl = createLaserController(laserState => {
      presentationMgr.sendLaser(laserState);
      presenterConsole?.updateTools({ laser: laserState });
    });
    laserCtrl.setSize(state.preferences.pointer_size || 'md');
  }
  if (!annotationCtrl) {
    annotationCtrl = createAnnotationController(annState => {
      presentationMgr.sendAnnotation(annState);
      presenterConsole?.updateTools({ annotation: annState });
    });
  }
  if (!spotlightCtrl) {
    spotlightCtrl = createSpotlightController(spotState => {
      presentationMgr.sendSpotlight(spotState);
      presenterConsole?.updateTools({ spotlight: spotState });
    });
    spotlightCtrl.setRadius(state.preferences.spotlight_radius || 0.16);
  }
}

async function ensurePresenterConsoleLoaded() {
  if (presenterConsole) return presenterConsole;
  await ensureToolsLoaded();
  const { createPresenterConsoleView } = await import('./components/presenter-console.js');
  presenterConsole = createPresenterConsoleView(consoleMount, {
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
    onPenWidth: width => annotationCtrl.setWidth(width, presentationMgr.getState().current),
    onPenDown: (slide, x, y) => annotationCtrl.beginStroke(slide, x, y),
    onPenMove: (slide, x, y) => annotationCtrl.extendStroke(slide, x, y),
    onPenUp: slide => annotationCtrl.endStroke(slide),
    onPenUndo: slide => annotationCtrl.undo(slide),
    onPenClear: slide => annotationCtrl.clearSlide(slide),
    onToggleSpotlight: () => spotlightCtrl.toggle(),
    onSpotlightMove: (x, y) => spotlightCtrl.move(x, y),
    onSpotlightRadius: r => spotlightCtrl.setRadius(r),
    onTogglePause: () => presentationMgr.setPaused(!presentationMgr.getState().paused),
    onToggleBookmark: async slideNum => {
      if (!state.activeDeckMeta || !state.user) return [];
      const bookmarks = await fileManager.toggleBookmark(state.user.id, state.activeDeckMeta.id, slideNum);
      state.activeDeckMeta = { ...state.activeDeckMeta, bookmarks };
      showToast(bookmarks.includes(slideNum) ? `Bookmarked slide ${slideNum}.` : `Removed bookmark on slide ${slideNum}.`);
      return bookmarks;
    },
    onSaveNotes: async (slideNum, text) => {
      if (!state.activeDeckMeta || !state.user) return;
      state.customNotesMap[slideNum] = text;
      await databaseService.saveSpeakerNotes(state.activeDeckMeta.id, state.customNotesMap, state.user.id);
      storageService.syncSpeakerNotesToCloud(state.activeDeckMeta.id, state.customNotesMap).catch(() => {});
      showToast(`Saved speaker notes for slide ${slideNum}.`, { type: 'success' });
    },
    onGenerateNotes: async (slideNum, style = 'short') => {
      await generateNotesForSlide(slideNum, style);
    },
    onReadNotes: text => {
      if (!text?.trim()) {
        showToast('No speaker notes to read on this slide.', { type: 'warning' });
        return;
      }
      speakText(text, {
        lang: voiceCtrl.getState().language,
        rate: state.preferences.voice_rate,
        volume: state.preferences.voice_volume,
      });
    },
    onCopyNotes: async text => {
      await navigator.clipboard?.writeText(text || '').catch(() => {});
      showToast('Speaker notes copied.', { type: 'success' });
    },
    onExportNotes: () => exportSpeakerNotesTxt(),
    onQuickAi: async mode => {
      await runInlinePresenterAi(mode);
    },
    onToggleVoice: () => voiceCtrl.toggle(),
    onVoiceLangChange: lang => voiceCtrl.setLanguage(lang),
    onVoiceTtsChange: flag => voiceCtrl.setTtsEnabled(flag),
  });
  return presenterConsole;
}

const presentationMgr = createPresentationManager({
  onStateChange: slideState => {
    state.aiSlideNumber = slideState.current;
    nluConversation.updatePresentationState({
      currentSlide: slideState.current,
      totalSlides: slideState.total,
      currentTopic: state.extractedDeck?.slides?.[slideState.current - 1]?.title || '',
      isPresenting: true,
    });
    analyticsTracker.recordSlideVisit(slideState.current, slideState.total);
    presenterConsole?.updateSlideState(slideState, state.customNotesMap);
    annotationCtrl?.syncSlide(slideState.current);
    pushRemoteState(slideState, presentationMgr.getTimers());
  },
  onPausedChange: paused => {
    presenterConsole?.updateSlideState({ ...presentationMgr.getState(), paused }, state.customNotesMap);
    pushRemoteState(presentationMgr.getState(), presentationMgr.getTimers());
  },
  onFindResult: res => {
    const msg = res.found
      ? `Found “${res.query}” on slide ${res.current}.`
      : `No slide matched “${res.query}”.`;
    showToast(msg, { type: res.found ? 'success' : 'warning' });
  },
  onTimerTick: timers => {
    presenterConsole?.updateTimers(timers);
    pushRemoteState(presentationMgr.getState(), timers);
  },
  onTimeWarning: msg => showToast(msg, { type: 'warning', duration: 5000 }),
  onScreenInfo: msg => presenterConsole?.setScreenTip(msg),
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

async function executeNluAction(action) {
  const total = presentationMgr.getState().total || state.extractedDeck?.totalSlides || 0;
  const current = presentationMgr.isPresenting()
    ? (presentationMgr.getState().current || 1)
    : (state.aiSlideNumber || 1);

  if (action.type === 'SLIDEPILOT_START_PRESENT') {
    if (!presentationMgr.isPresenting() && (state.activeDeckMeta || state.presentations[0])) {
      await launchPresentation(state.activeDeckMeta?.id || state.presentations[0].id);
      const st = presentationMgr.getState();
      return { ok: true, current: st.current, total: st.total, isPresenting: true };
    }
    return { ok: presentationMgr.isPresenting(), error: 'Upload a presentation first.' };
  }
  if (action.type === 'SLIDEPILOT_END_PRESENT') {
    if (presentationMgr.isPresenting()) {
      presentationMgr.endPresentation(true);
      return { ok: true, current, isPresenting: false };
    }
    return { ok: false, error: 'No presentation is currently active.' };
  }
  if (action.type === 'SLIDEPILOT_TOGGLE_LASER') {
    await ensureToolsLoaded();
    if (annotationCtrl.getState(1).active) annotationCtrl.toggle(false, presentationMgr.getState().current);
    laserCtrl.toggle();
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_TOGGLE_PEN') {
    await ensureToolsLoaded();
    if (laserCtrl.getState().active) laserCtrl.toggle(false);
    annotationCtrl.toggle(undefined, presentationMgr.getState().current);
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_PEN_TOOL') {
    await ensureToolsLoaded();
    const slideNum = presentationMgr.getState().current || 1;
    if (laserCtrl.getState().active && action.active !== false) laserCtrl.toggle(false);
    if (action.active !== undefined) annotationCtrl.toggle(Boolean(action.active), slideNum);
    else if (!annotationCtrl.getState(slideNum).active) annotationCtrl.toggle(true, slideNum);
    if (action.tool) annotationCtrl.setTool(action.tool, slideNum);
    if (action.color) annotationCtrl.setColor(action.color, slideNum);
    if (action.width !== undefined) annotationCtrl.setWidth(action.width, slideNum);
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_PEN_WIDTH') {
    await ensureToolsLoaded();
    const slideNum = presentationMgr.getState().current || 1;
    if (!annotationCtrl.getState(slideNum).active) annotationCtrl.toggle(true, slideNum);
    if (action.tool) annotationCtrl.setTool(action.tool, slideNum);
    const nextWidth = annotationCtrl.adjustWidth(action.delta || 2, slideNum);
    return { ok: true, current, width: nextWidth };
  }
  if (action.type === 'SLIDEPILOT_MIC') {
    if (action.muted) {
      voiceCtrl.stop();
    } else {
      voiceCtrl.start();
    }
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_OPEN_PAGE') {
    openPage(action.page || 'settingsPage');
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_SHOW_CONTROLS') {
    if (presentationMgr.isPresenting()) {
      consoleMount.classList.remove('hidden');
      consoleMount.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return { ok: true, current };
    }
    if (state.activeDeckMeta || state.presentations[0]) {
      await launchPresentation(state.activeDeckMeta?.id || state.presentations[0].id);
      const st = presentationMgr.getState();
      return { ok: true, current: st.current, total: st.total, isPresenting: true };
    }
    return { ok: false, error: 'Upload or select a presentation first to open presentation controls.' };
  }
  if (action.type === 'SLIDEPILOT_ZOOM') {
    if (presentationMgr.isPresenting()) {
      presentationMgr.zoomBy(action.value || 1.25);
      return { ok: true, current, target: 'projector' };
    }
    state.previewZoom = Math.max(0.6, Math.min(2.5, Number((state.previewZoom * (action.value || 1.25)).toFixed(2))));
    renderActivePage();
    return { ok: true, current, target: 'preview', zoom: state.previewZoom };
  }
  if (action.type === 'SLIDEPILOT_ZOOM_RESET') {
    if (presentationMgr.isPresenting()) {
      presentationMgr.resetZoom();
      return { ok: true, current, target: 'projector' };
    }
    state.previewZoom = 1;
    renderActivePage();
    return { ok: true, current, target: 'preview', zoom: 1 };
  }
  if (action.type === 'SLIDEPILOT_CLEAR_ANNOTATIONS') {
    await ensureToolsLoaded();
    annotationCtrl.clearSlide(presentationMgr.getState().current || 1);
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_TOGGLE_SPOTLIGHT') {
    await ensureToolsLoaded();
    spotlightCtrl.toggle();
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_GENERATE_NOTES') {
    const targetSlide = presentationMgr.isPresenting() ? presentationMgr.getState().current : state.aiSlideNumber;
    await generateNotesForSlide(targetSlide || 1, action.style || 'short');
    return { ok: true, current: targetSlide || 1 };
  }
  if (action.type === 'SLIDEPILOT_NAV') {
    const next = Math.max(1, Math.min(total || 1, current + Number(action.delta || 0)));
    state.aiSlideNumber = next;
    state.previewZoom = 1;
    if (presentationMgr.isPresenting()) presentationMgr.sendAction(action);
    else renderActivePage();
    const title = state.extractedDeck?.slides?.[next - 1]?.title || '';
    return { ok: true, current: next, total, currentSlideTitle: title };
  }
  if (action.type === 'SLIDEPILOT_GOTO') {
    const target = action.page === 'last' ? (total || 1) : Number(action.page || 1);
    if (total && (target < 1 || target > total)) {
      return { ok: false, error: `Slide ${target} does not exist (1–${total}).` };
    }
    state.aiSlideNumber = target;
    state.previewZoom = 1;
    if (presentationMgr.isPresenting()) presentationMgr.sendAction({ type: 'SLIDEPILOT_GOTO', page: target });
    else renderActivePage();
    const title = state.extractedDeck?.slides?.[target - 1]?.title || '';
    return { ok: true, current: target, total, currentSlideTitle: title };
  }
  if (action.type === 'SLIDEPILOT_FIND_SLIDE') {
    const q = String(action.query || '').trim().toLowerCase();
    const match = (state.extractedDeck?.slides || []).find(
      s => `${s.title || ''} ${s.text || ''}`.toLowerCase().includes(q)
    );
    if (presentationMgr.isPresenting()) presentationMgr.sendAction(action);
    if (match) {
      state.aiSlideNumber = match.slideNumber;
      state.previewZoom = 1;
      if (!presentationMgr.isPresenting()) renderActivePage();
      return { ok: true, found: true, current: match.slideNumber, total, currentSlideTitle: match.title };
    }
    return { ok: true, found: false, current };
  }
  if (action.type === 'SLIDEPILOT_SCREEN_MODE') {
    presentationMgr.setScreenMode(action.mode || 'normal');
    return { ok: true, current };
  }
  if (action.type === 'SLIDEPILOT_PAUSE') {
    presentationMgr.setPaused(Boolean(action.paused));
    return { ok: true, current, paused: Boolean(action.paused) };
  }
  presentationMgr.sendAction(action);
  return { ok: true, current };
}

const nluEngine = createNluEngine({
  conversationManager: nluConversation,
  classifyWithAi: aiService.classifyVoiceIntent,
  getPresentationState: () => {
    const presenting = presentationMgr.isPresenting();
    const slideNum = presenting ? (presentationMgr.getState().current || 1) : (state.aiSlideNumber || 1);
    const slides = state.extractedDeck?.slides || [];
    return {
      currentSlide: slideNum,
      totalSlides: presentationMgr.getState().total || state.extractedDeck?.totalSlides || 0,
      currentTopic: slides[slideNum - 1]?.title || '',
      isPresenting: presenting,
      isPaused: presentationMgr.getState().paused,
      hasDeck: Boolean(state.extractedDeck && slides.length),
      preferredLanguage: state.preferences?.voice_language || 'en-IN',
    };
  },
  executeAction: executeNluAction,
  askAiCopilot: async ({ prompt, mode, language, currentSlide }) => {
    state.aiSlideNumber = currentSlide || state.aiSlideNumber;
    if (presentationMgr.isPresenting()) {
      await runInlinePresenterAi(mode, prompt, language?.code || '');
      const last = state.aiMessages[state.aiMessages.length - 1];
      return { text: last?.content || '', provider: last?.provider, model: last?.model };
    }
    await runCopilotAiCall(prompt, mode, mode === 'diagram', false, language?.code || '');
    const last = state.aiMessages[state.aiMessages.length - 1];
    return { text: last?.content || '', provider: last?.provider, model: last?.model };
  },
});

const voiceCtrl = createVoiceController({
  nluEngine,
  getContext: () => ({
    currentSlide: presentationMgr.getState().current || state.aiSlideNumber,
    totalSlides: presentationMgr.getState().total || state.extractedDeck?.totalSlides || 1,
    isPaused: presentationMgr.getState().paused,
    isPresenting: presentationMgr.isPresenting(),
    hasDeck: Boolean(state.extractedDeck),
  }),
  onStatusChange: voiceState => {
    presenterConsole?.updateVoice(voiceState);
    if (voiceState.lastNlu) state.lastNluDebug = voiceState.lastNlu;
    if (state.currentPage === 'voicePage' || state.currentPage === 'aiPage') renderActivePage();
  },
  onCommandRecorded: ({ success }) => {
    analyticsTracker.recordVoiceCommand(success);
  },
  onExecuteAction: executeNluAction,
});

// --- Preferences & Theme ---
function applyPreferences(nextPrefs) {
  state.preferences = nextPrefs;
  preferencesService.applyDocumentPreferences(nextPrefs);
  const effectiveTheme = preferencesService.resolveEffectiveTheme(nextPrefs.theme);
  document.querySelector('#setLightTheme')?.setAttribute('aria-pressed', String(effectiveTheme === 'light'));
  document.querySelector('#setDarkTheme')?.setAttribute('aria-pressed', String(effectiveTheme === 'dark'));
}

async function handlePreferenceChange(key, value) {
  const updatedValue = preferencesService.setPreference(key, value);
  applyPreferences(preferencesService.getAllPreferences());

  if (key === 'voice_language') voiceCtrl.setLanguage(updatedValue);
  if (key === 'voice_tts') voiceCtrl.setTtsEnabled(updatedValue);
  if (key === 'wake_word') voiceCtrl.setWakeGateEnabled(updatedValue);
  if (key === 'pointer_size' && laserCtrl) laserCtrl.setSize(updatedValue);
  if (key === 'spotlight_radius' && spotlightCtrl) spotlightCtrl.setRadius(updatedValue);

  if (state.user && state.storageMode === 'cloud') {
    preferencesService.syncPreferences({ userId: state.user.id }).catch(() => {});
  }
  renderActivePage();
}

function exportSpeakerNotesTxt() {
  if (!state.extractedDeck) return;
  const lines = [`SlidePilot AI — Speaker Notes: ${state.activeDeckMeta?.name || 'Presentation'}`, ''];
  for (const slide of state.extractedDeck.slides) {
    const note = state.customNotesMap[slide.slideNumber] ?? slide.notes ?? '';
    lines.push(`=== Slide ${slide.slideNumber}: ${slide.title || 'Untitled'} ===`);
    lines.push(note.trim() || '(No speaker notes)');
    lines.push('');
  }
  downloadTextFile(`${(state.activeDeckMeta?.name || 'speaker-notes').replace(/[^\w.-]+/g, '_')}_notes.txt`, lines.join('\n'), 'text/plain');
  showToast('Speaker notes exported as .txt.', { type: 'success' });
}

function downloadTextFile(filename, content, mime = 'text/plain') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Auth & Screen Routing ---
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
      setup: state.storageMode === 'cloud' ? false : !authService.hasAnyLocalAccount(),
      statusMessage: 'Please log in or sign up to access SlidePilot AI.',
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
    openLoginModal({ setup: state.storageMode === 'cloud' ? false : !authService.hasAnyLocalAccount() });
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
  stopRehearsalMic();
  clearInterval(rehearsalTimer);
  rehearsalMgr?.cancel?.();
  state.rehearsalSnapshot = null;
  voiceCtrl.stop();
  stopSpeaking();
  await authService.signOut();
  state.user = null;
  state.presentations = [];
  state.sessions = [];
  state.rehearsals = [];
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
  const [decks, usage] = await Promise.all([
    fileManager.list(state.user.id, state.filter),
    databaseService.getStorageUsage(state.user.id).catch(() => ({ deckCount: 0, totalBytes: 0 })),
  ]);
  const cloudErr = storageService.getLastError();
  state.cloudSyncError = cloudErr?.message || '';
  state.presentations = decks;
  state.storageUsage = usage;
  state.loadingLibrary = false;
  if (state.cloudSyncError && state.storageMode === 'cloud') {
    showToast(state.cloudSyncError, { type: 'warning', duration: 6000 });
  }
  renderActivePage();
}

async function selectDeckContext(deckId) {
  if (!deckId || !state.user) return null;
  let loaded = null;
  try {
    loaded = await fileManager.loadPlayableFile(state.user.id, deckId);
  } catch (err) {
    showToast(err?.message || 'Could not retrieve presentation from storage.', { type: 'error', duration: 6000 });
    return null;
  }
  if (!loaded) {
    const cloudErr = storageService.getLastError();
    showToast(cloudErr?.message || 'Could not locate this presentation file.', { type: 'error' });
    return null;
  }
  state.activeDeckMeta = loaded.metadata;
  state.extractedDeck = await extractPresentationDeck(loaded.file);
  if (state.extractedDeck.totalSlides && !loaded.metadata.slideCount) {
    await fileManager.updateSlideCount(state.user.id, deckId, state.extractedDeck.totalSlides);
  }
  let savedNotes = await databaseService.getSpeakerNotes(deckId, state.user.id);
  if ((!savedNotes || !Object.keys(savedNotes.notesBySlide || {}).length) && state.storageMode === 'cloud') {
    const cloudNotes = await storageService.getSpeakerNotesFromCloud(deckId).catch(() => null);
    if (cloudNotes?.notesBySlide && Object.keys(cloudNotes.notesBySlide).length) {
      await databaseService.saveSpeakerNotes(deckId, cloudNotes.notesBySlide, state.user.id).catch(() => {});
      savedNotes = cloudNotes;
    }
  }
  state.customNotesMap = savedNotes?.notesBySlide || {};
  state.aiSlideNumber = 1;
  let chatMsgs = await aiAssistant.loadMessages(deckId, state.user.id);
  if (!chatMsgs.length && state.storageMode === 'cloud') {
    const cloudChats = await storageService.getChatHistoryFromCloud(deckId).catch(() => null);
    if (cloudChats?.length) {
      await databaseService.saveChatHistory(deckId, cloudChats, state.user.id).catch(() => {});
      chatMsgs = cloudChats;
    }
  }
  state.aiMessages = chatMsgs;
  return loaded;
}

async function handleFileUpload(file, category = 'General') {
  if (!state.user) return null;
  try {
    const duplicate = await fileManager.findDuplicateCandidate(state.user.id, file);
    if (duplicate) {
      const proceed = await showConfirmModal({
        title: 'Similar presentation already exists',
        message: `“${duplicate.name}” (${file.name}) is already in your library. Import an additional copy?`,
        confirmText: 'Import copy',
      });
      if (!proceed) return null;
    }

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
    if (state.storageMode === 'cloud' && meta.cloudError) {
      showToast(`Saved locally, but Cloud Sync failed: ${meta.cloudError}`, { type: 'warning', duration: 7000 });
    } else if (state.storageMode === 'cloud' && meta.cloudSynced) {
      showToast(`Uploaded & synced “${meta.name}” to Cloud (${extracted.totalSlides} slides).`, { type: 'success' });
    } else {
      showToast(`Imported “${meta.name}” (${extracted.totalSlides} slides).`, { type: 'success' });
    }
    return meta.id;
  } catch (err) {
    showToast(err.message || 'Could not import this file.', { type: 'error' });
    return null;
  }
}

async function launchPresentation(deckId) {
  if (!state.user) return;
  try {
    if (state.preferences.default_presentation_mode === 'rehearsal') {
      await selectDeckContext(deckId);
      openPage('rehearsalPage');
      return;
    }
    const consoleCtrl = await ensurePresenterConsoleLoaded();
    const loaded = await selectDeckContext(deckId);
    if (!loaded) return;

    consoleMount.classList.remove('hidden');
    consoleCtrl.mount(state.activeDeckMeta, state.extractedDeck);
    consoleCtrl.updateVoice(voiceCtrl.getState());
    consoleCtrl.updateTools({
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
    if (state.preferences.default_zoom && state.preferences.default_zoom !== 1) {
      presentationMgr.zoomBy(state.preferences.default_zoom);
    }
    consoleMount.scrollIntoView({ behavior: 'smooth', block: 'start' });
    refreshLibrary();
  } catch (err) {
    showToast(err.message || 'Could not start presentation.', { type: 'error' });
  }
}

async function generateNotesForSlide(slideNum, style = 'short') {
  if (!state.extractedDeck) return;
  const slide = state.extractedDeck.slides[slideNum - 1];
  const nextSlide = state.extractedDeck.slides[slideNum] || null;
  presenterConsole?.setNotesValue('Generating speaker notes…');
  try {
    const notes = await aiService.generateSpeakerNotes({
      presentationName: state.activeDeckMeta?.name,
      slide,
      nextSlide,
      style,
    });
    state.customNotesMap[slideNum] = notes;
    presenterConsole?.setNotesValue(notes);
    await databaseService.saveSpeakerNotes(state.activeDeckMeta.id, state.customNotesMap, state.user.id);
    storageService.syncSpeakerNotesToCloud(state.activeDeckMeta.id, state.customNotesMap).catch(() => {});
    showToast('Speaker notes generated and saved.', { type: 'success' });
  } catch (err) {
    presenterConsole?.setNotesValue(state.customNotesMap[slideNum] ?? slide?.notes ?? '');
    showToast(err.message || 'Could not generate AI notes.', { type: 'error' });
  }
}

async function runInlinePresenterAi(mode, customPrompt = null, responseLanguage = '') {
  const slideNum = presentationMgr.getState().current || 1;
  const promptMap = {
    explain: 'Explain the current slide in clear, simple language.',
    summarize: 'Summarize this slide in 2 concise bullet points.',
    keypoints: 'List the key takeaways from this slide.',
    diagram: 'Explain the diagram, chart, or visual structure on this slide.',
    delivery: 'Suggest how I should explain this slide and transition to the next one.',
  };
  const prompt = customPrompt || promptMap[mode] || promptMap.explain;
  presenterConsole?.setAiSnippet('<em>Asking SlidePilot AI…</em>', true);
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
      responseLanguage,
      history: state.aiMessages,
      includeVisual: mode === 'diagram',
      onStreamUpdate: msgs => {
        const last = msgs[msgs.length - 1];
        if (last?.role === 'assistant') {
          presenterConsole?.setAiSnippet(`<div class="ai-markdown">${renderSafeMarkdown(last.content || 'Thinking…')}</div>`, true);
        }
      },
    });
    state.aiMessages = updated;
  } catch (err) {
    presenterConsole?.setAiSnippet(`<span style="color:var(--amber);">${escapeHtml(err.message)}</span>`, true);
  }
}

async function runCopilotAiCall(prompt, mode = 'chat', includeVisual = false, replaceLastAssistant = false, responseLanguage = '') {
  state.aiMessages = await aiAssistant.ask({
    ownerId: state.user?.id,
    presentationId: state.activeDeckMeta?.id,
    deckMeta: state.activeDeckMeta,
    extractedDeck: state.extractedDeck,
    currentSlideNumber: state.aiSlideNumber,
    customNotesMap: state.customNotesMap,
    prompt,
    mode,
    responseLanguage,
    history: state.aiMessages,
    includeVisual,
    replaceLastAssistant,
    onStreamUpdate: msgs => {
      state.aiMessages = msgs;
      renderActivePage();
    },
  });
}

async function handleAiPrompt(prompt, mode = 'chat', includeVisual = false, replaceLastAssistant = false) {
  if (state.aiSending) return;
  if (mode !== 'nlu' && !state.activeDeckMeta) return;

  state.aiSending = true;
  state.aiError = '';
  renderActivePage();
  try {
    if (mode === 'nlu' && !replaceLastAssistant) {
      const nluRes = await nluEngine.processInput(prompt, { inputType: 'text' });
      const cls = nluRes.classification;
      state.lastNluDebug = {
        intent: cls.intent,
        category: cls.category,
        confidence: cls.confidence,
        language: cls.language?.label || cls.language?.code,
        source: cls.source,
        planStatus: nluRes.plan?.status,
        latencyMs: nluRes.latencyMs,
      };
      const ranCopilot = nluRes.executedOutcomes.some(o => o.action?.type === 'SLIDEPILOT_AI_COMMAND');
      if (ranCopilot) {
        const last = state.aiMessages[state.aiMessages.length - 1];
        if (last) {
          last.nluIntent = cls.intent;
          last.nluConfidence = cls.confidence;
        }
      } else {
        const userMsg = {
          id: createId(),
          role: 'user',
          content: prompt,
          mode: 'nlu',
          slideNumber: state.aiSlideNumber,
          createdAt: new Date().toISOString(),
        };
        const assistantMsg = {
          id: createId(),
          role: 'assistant',
          content: nluRes.responseText || 'Done.',
          mode: 'nlu',
          slideNumber: state.aiSlideNumber,
          provider: cls.source || 'local-nlu',
          nluIntent: cls.intent,
          nluConfidence: cls.confidence,
          createdAt: new Date().toISOString(),
        };
        state.aiMessages = [...state.aiMessages, userMsg, assistantMsg];
        if (state.activeDeckMeta?.id && state.user?.id) {
          await databaseService.saveChatHistory(state.activeDeckMeta.id, state.aiMessages, state.user.id);
        }
      }
    } else {
      await runCopilotAiCall(prompt, mode, includeVisual, replaceLastAssistant);
      const last = state.aiMessages[state.aiMessages.length - 1];
      if (last?.content) {
        nluConversation.addTurn({
          role: 'user',
          content: prompt,
          slideNumber: state.aiSlideNumber,
          topic: state.extractedDeck?.slides?.[state.aiSlideNumber - 1]?.title || '',
        });
        nluConversation.addTurn({
          role: 'assistant',
          content: last.content,
          slideNumber: state.aiSlideNumber,
          topic: state.extractedDeck?.slides?.[state.aiSlideNumber - 1]?.title || '',
        });
      }
    }
  } catch (err) {
    state.aiError = err.message || 'AI Assistant error.';
    showToast(state.aiError, { type: 'error' });
  } finally {
    state.aiSending = false;
    renderActivePage();
  }
}

// --- Rehearsal Mode Helpers ---
function stopRehearsalMic() {
  state.rehearsalMicListening = false;
  try { rehearsalRecognition?.abort(); } catch {}
  rehearsalRecognition = null;
}

function toggleRehearsalMic() {
  if (state.rehearsalMicListening) {
    stopRehearsalMic();
    renderActivePage();
    return;
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showToast('SpeechRecognition is unavailable in this browser. Type your practice notes instead.', { type: 'warning' });
    return;
  }
  const rec = new Recognition();
  rehearsalRecognition = rec;
  rec.lang = state.preferences.voice_language || 'en-IN';
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = event => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal && rehearsalMgr) {
        const transcript = event.results[i][0]?.transcript?.trim();
        if (transcript) {
          state.rehearsalSnapshot = rehearsalMgr.appendTranscript(transcript);
          if (state.currentPage === 'rehearsalPage') renderActivePage();
        }
      }
    }
  };
  rec.onerror = () => {
    stopRehearsalMic();
    if (state.currentPage === 'rehearsalPage') renderActivePage();
  };
  rec.onend = () => {
    if (state.rehearsalMicListening && rehearsalRecognition === rec) {
      try { rec.start(); } catch { stopRehearsalMic(); }
    }
  };
  state.rehearsalMicListening = true;
  rec.start();
  renderActivePage();
}

// --- Smartphone Remote Pairing & Real-Time Sync ---
const remotePreviewCache = new Map();
let lastRemoteSlideKey = '';
let latestRemoteDevices = [];
let remoteConnectSeq = 0;

function buildSlidePreviewPayload(slideNum) {
  const slide = state.extractedDeck?.slides?.[slideNum - 1];
  if (!slide) return null;
  const cacheKey = `${state.activeDeckMeta?.id || 'deck'}:${slideNum}:${slide.title || ''}:${slide.thumbnailHtml?.length || 0}`;
  if (remotePreviewCache.has(cacheKey)) {
    return remotePreviewCache.get(cacheKey);
  }
  let imageDataUrl = null;
  if (slide.thumbnailHtml) {
    const imgMatch = slide.thumbnailHtml.match(/src="(data:image\/[^"]+)"/i);
    if (imgMatch?.[1] && imgMatch[1].length <= 200_000) {
      imageDataUrl = imgMatch[1];
    } else if (slide.thumbnailHtml.includes('<svg') && slide.thumbnailHtml.length <= 160_000) {
      try {
        const encoded = btoa(unescape(encodeURIComponent(slide.thumbnailHtml)));
        const candidate = `data:image/svg+xml;base64,${encoded}`;
        if (candidate.length <= 200_000) imageDataUrl = candidate;
      } catch {}
    }
  }
  const payload = {
    slideNumber: slide.slideNumber,
    title: slide.title || `Slide ${slideNum}`,
    text: (slide.text || '').slice(0, 420),
    imageDataUrl,
  };
  if (remotePreviewCache.size > 60) remotePreviewCache.clear();
  remotePreviewCache.set(cacheKey, payload);
  return payload;
}

function getActiveSlideAspectRatio() {
  try {
    const svg = document.querySelector('#pcPreviewFrame svg');
    if (svg) {
      const vb = (svg.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number);
      if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return Number((vb[2] / vb[3]).toFixed(4));
    }
    const img = document.querySelector('#pcPreviewFrame img');
    if (img?.naturalWidth > 0 && img?.naturalHeight > 0) {
      return Number((img.naturalWidth / img.naturalHeight).toFixed(4));
    }
  } catch {}
  return 16 / 9;
}

function buildRemoteHostState(
  slideState = presentationMgr.getState(),
  timers = presentationMgr.getTimers(),
  { includePreviews = true } = {}
) {
  const current = slideState.current || 1;
  const total = slideState.total || state.extractedDeck?.totalSlides || 1;
  const slideObj = state.extractedDeck?.slides?.[current - 1];
  const notes = state.customNotesMap[current] ?? slideObj?.notes ?? slideState.notes ?? '';
  const payload = {
    current,
    total,
    title: slideState.title || state.activeDeckMeta?.name || 'Presentation',
    notes,
    paused: Boolean(slideState.paused),
    screenMode: slideState.screenMode || 'normal',
    totalElapsedSec: timers?.totalElapsedSec || 0,
    slideAspectRatio: getActiveSlideAspectRatio(),
  };
  if (includePreviews) {
    payload.currentPreview = buildSlidePreviewPayload(current);
    payload.nextPreview = current < total ? buildSlidePreviewPayload(current + 1) : null;
  }
  return payload;
}

async function handleIncomingRemoteCommand(command) {
  if (!command?.type) return;
  if (command.type === 'SLIDEPILOT_LASER') {
    await ensureToolsLoaded();
    presentationMgr.sendLaser({ ...command, pxSize: laserCtrl.getState().pxSize || 16 });
    presenterConsole?.updateTools({ laser: { ...command, pxSize: laserCtrl.getState().pxSize || 16 } });
    return;
  }
  if (command.type === 'SLIDEPILOT_SPOTLIGHT') {
    await ensureToolsLoaded();
    spotlightCtrl.toggle(Boolean(command.active));
    if (command.active) spotlightCtrl.move(command.x ?? 0.5, command.y ?? 0.5);
    return;
  }
  if (command.type === 'SLIDEPILOT_PEN_TOOL') {
    await ensureToolsLoaded();
    const slideNum = presentationMgr.getState().current || 1;
    if (laserCtrl.getState().active && command.active !== false) laserCtrl.toggle(false);
    annotationCtrl.toggle(Boolean(command.active), slideNum);
    if (command.tool) annotationCtrl.setTool(command.tool, slideNum);
    if (command.color) annotationCtrl.setColor(command.color, slideNum);
    if (command.width !== undefined) annotationCtrl.setWidth(command.width, slideNum);
    return;
  }
  if (command.type === 'SLIDEPILOT_PEN_STROKE') {
    await ensureToolsLoaded();
    const slideNum = presentationMgr.getState().current || 1;
    if (!annotationCtrl.getState(slideNum).active && ['down', 'move'].includes(command.action)) {
      annotationCtrl.toggle(true, slideNum);
    }
    if (command.tool) annotationCtrl.setTool(command.tool, slideNum);
    if (command.color) annotationCtrl.setColor(command.color, slideNum);
    if (command.width !== undefined) annotationCtrl.setWidth(command.width, slideNum);
    if (command.action === 'down') annotationCtrl.beginStroke(slideNum, command.x, command.y);
    else if (command.action === 'move') annotationCtrl.extendStroke(slideNum, command.x, command.y);
    else if (command.action === 'up') annotationCtrl.endStroke(slideNum);
    else if (command.action === 'undo') annotationCtrl.undo(slideNum);
    else if (command.action === 'clear') annotationCtrl.clearSlide(slideNum);
    return;
  }
  if (command.type === 'SLIDEPILOT_SCREEN_MODE') {
    presentationMgr.setScreenMode(command.mode || 'normal');
    return;
  }
  if (command.type === 'SLIDEPILOT_END_PRESENT') {
    if (presentationMgr.isPresenting()) presentationMgr.endPresentation(true);
    return;
  }
  presentationMgr.sendAction(command);
}

async function ensureHostRemoteSession(backendOrigin = state.remoteBackendOrigin, { onWaking } = {}) {
  const cleanOrigin = safeNormalizeRemoteOrigin(backendOrigin) || window.location.origin;
  if (state.remoteHostSession && state.remoteTransport && state.remoteBackendOrigin === cleanOrigin) {
    return state.remoteHostSession;
  }
  const token = await authService.getAccessToken().catch(() => null);
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const { createHostRemoteTransport, fetchWithTimeout } = await import('./services/remote-transport.js');
  const isRemoteHttps = cleanOrigin !== window.location.origin && cleanOrigin.startsWith('https://');
  const initialState = buildRemoteHostState(undefined, undefined, { includePreviews: true });
  lastRemoteSlideKey = `${initialState.current}:${initialState.total}:${initialState.notes}:${initialState.title}`;

  async function requestSession(timeoutMs) {
    const res = await fetchWithTimeout(
      `${cleanOrigin}/api/remote/sessions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requireApproval: true,
          state: initialState,
        }),
      },
      timeoutMs
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Remote session endpoint unavailable (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  let session;
  try {
    session = await requestSession(isRemoteHttps ? 25_000 : 8_000);
  } catch (err) {
    const retriable = isRemoteHttps && (!err.status || err.status >= 502 || err.name === 'AbortError');
    if (!retriable) {
      throw err?.name === 'AbortError'
        ? new Error('Local backend timed out. Make sure `npm run dev` or `npm run server` is running.')
        : err;
    }
    onWaking?.();
    await new Promise(r => setTimeout(r, 2500));
    session = await requestSession(30_000).catch(retryErr => {
      throw retryErr?.name === 'AbortError'
        ? new Error('Online backend timed out while waking up. Try again in a few seconds.')
        : retryErr;
    });
  }

  state.remoteBackendOrigin = cleanOrigin;
  state.remoteHostSession = session;
  state.remoteTransport = createHostRemoteTransport({
    backendOrigin: cleanOrigin,
    sessionId: session.sessionId,
    hostToken: session.hostToken,
    onCommand: msg => handleIncomingRemoteCommand(msg.command),
    onPairRequest: device => {
      showToast(`Pairing request from “${device?.deviceName || 'Smartphone'}”. Open Connect Smartphone to approve.`, {
        type: 'warning',
        duration: 6000,
      });
    },
    onDevicesUpdated: info => {
      const devices = info.devices || [];
      latestRemoteDevices = devices;
      const pendingCount = devices.filter(d => d.status === 'pending').length;
      const connectedCount = devices.filter(d => d.status === 'approved' && d.connected).length;
      presenterConsole?.setRemoteStatus(connectedCount, pendingCount);
      state.remoteModal?.update({
        devices,
        ...(info.remoteEnabled !== undefined ? { remoteEnabled: info.remoteEnabled } : {}),
        ...(info.pairingCode !== undefined ? { pairingCode: info.pairingCode } : {}),
        ...(info.pairingExpiresAt !== undefined ? { pairingExpiresAt: info.pairingExpiresAt } : {}),
      });
    },
    onStatusChange: status => {
      state.remoteModal?.update({ transportMode: status.mode });
    },
  });
  return session;
}

async function fetchRemoteNetworkInfo(backendOrigin, headers) {
  const cleanOrigin = safeNormalizeRemoteOrigin(backendOrigin) || window.location.origin;
  try {
    const { fetchWithTimeout } = await import('./services/remote-transport.js');
    const res = await fetchWithTimeout(`${cleanOrigin}/api/remote/network`, { headers }, 8_000);
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

async function openRemotePairingModal() {
  const token = await authService.getAccessToken().catch(() => null);
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const [{ createRemoteConnectModal }, { normalizeBackendOrigin }] = await Promise.all([
    import('./components/remote-connect-modal.js'),
    import('./services/remote-transport.js'),
  ]);

  const activeSession = state.remoteHostSession;
  const activeTransportMode = activeSession ? (state.remoteTransport?.getMode?.() || 'connecting') : null;

  async function connectModalToBackend(targetOrigin) {
    const seq = ++remoteConnectSeq;
    const cleanTarget = safeNormalizeRemoteOrigin(targetOrigin);
    if (!cleanTarget) {
      state.remoteModal?.update({
        pairingCode: '',
        pairingExpiresAt: null,
        remoteEnabled: false,
        transportMode: 'offline',
        backendError: 'Enter your HTTPS backend URL (for example https://slidepilot-ai.onrender.com) and click Apply.',
      });
      return;
    }

    try {
      const [fetchedNet, createdSession] = await Promise.all([
        fetchRemoteNetworkInfo(cleanTarget, headers),
        ensureHostRemoteSession(cleanTarget, {
          onWaking: () => {
            if (seq === remoteConnectSeq) {
              state.remoteModal?.update({ transportMode: 'waking', backendError: '' });
            }
          },
        }),
      ]);
      if (seq !== remoteConnectSeq) return;
      state.remoteModal?.update({
        networkInfo: fetchedNet,
        devices: latestRemoteDevices,
        pairingCode: createdSession.pairingCode,
        pairingExpiresAt: createdSession.pairingExpiresAt,
        remoteEnabled: createdSession.remoteEnabled !== false,
        transportMode: state.remoteTransport?.getMode?.() || 'connecting',
        backendError: '',
      });
    } catch (err) {
      if (seq !== remoteConnectSeq) return;
      state.remoteModal?.update({
        pairingCode: '',
        pairingExpiresAt: null,
        remoteEnabled: false,
        transportMode: 'offline',
        backendError: err?.message || 'Remote session endpoint unavailable.',
      });
    }
  }

  state.remoteModal?.close?.();
  state.remoteModal = createRemoteConnectModal({
    networkInfo: {},
    initialSession: activeSession,
    initialMode: state.remoteConnectionMode,
    initialInternetOrigin: state.remoteInternetOrigin,
    backendError: '',
    onRegenerateCode: () => state.remoteTransport?.regenerateCode(),
    onApproveDevice: (deviceId, approved) => state.remoteTransport?.approveDevice(deviceId, approved),
    onDisconnectDevice: deviceId => state.remoteTransport?.disconnectDevice(deviceId),
    onDisconnectAll: () => state.remoteTransport?.disconnectAll(),
    onToggleRemote: enabled => state.remoteTransport?.toggleRemote(enabled),
    onEndSession: async () => {
      await closeRemoteSession();
      showToast('Remote session ended and all devices disconnected.');
    },
    onModeChange: async (mode, customUrl) => {
      state.remoteConnectionMode = mode;
      try { localStorage.setItem('slidepilot-remote-mode', mode); } catch {}

      if (mode === 'internet') {
        const rawTarget = (customUrl || state.remoteInternetOrigin || '').trim();
        if (!rawTarget) {
          remoteConnectSeq += 1;
          await closeRemoteSession({ keepModal: true, awaitEnd: false });
          state.remoteModal?.update({
            pairingCode: '',
            pairingExpiresAt: null,
            remoteEnabled: false,
            transportMode: 'offline',
            backendError: 'Enter an HTTPS backend URL (e.g. https://slidepilot-ai.onrender.com) and click Apply.',
          });
          return;
        }
        try {
          const normalized = normalizeBackendOrigin(rawTarget);
          state.remoteInternetOrigin = normalized;
          try { localStorage.setItem('slidepilot-remote-backend', normalized); } catch {}
          if (normalized !== state.remoteBackendOrigin || !state.remoteHostSession) {
            await closeRemoteSession({ keepModal: true, awaitEnd: false });
            state.remoteBackendOrigin = normalized;
            await connectModalToBackend(normalized);
            if (state.remoteHostSession) {
              showToast('Connected to Internet Mode backend.', { type: 'success' });
            }
          }
        } catch (err) {
          state.remoteModal?.update({
            pairingCode: '',
            pairingExpiresAt: null,
            remoteEnabled: false,
            transportMode: 'offline',
            backendError: err.message,
          });
          showToast(err.message, { type: 'error' });
        }
      } else if (mode === 'local') {
        if (state.remoteBackendOrigin !== window.location.origin || !state.remoteHostSession) {
          await closeRemoteSession({ keepModal: true, awaitEnd: false });
          state.remoteBackendOrigin = window.location.origin;
          await connectModalToBackend(window.location.origin);
        } else {
          const localNet = await fetchRemoteNetworkInfo(window.location.origin, headers);
          state.remoteModal?.update({ networkInfo: localNet });
        }
      }
    },
    onClose: () => {
      state.remoteModal = null;
    },
  });

  if (activeSession && activeTransportMode) {
    state.remoteModal.update({ transportMode: activeTransportMode });
  }
  const initialTarget =
    state.remoteConnectionMode === 'internet'
      ? state.remoteInternetOrigin
      : window.location.origin;
  connectModalToBackend(initialTarget);
}

function pushRemoteState(slideState, timers) {
  if (!state.remoteHostSession || !state.remoteTransport) return;
  const current = slideState?.current || 1;
  const total = slideState?.total || state.extractedDeck?.totalSlides || 1;
  const slideObj = state.extractedDeck?.slides?.[current - 1];
  const notes = state.customNotesMap[current] ?? slideObj?.notes ?? slideState?.notes ?? '';
  const title = slideState?.title || state.activeDeckMeta?.name || 'Presentation';
  const slideKey = `${current}:${total}:${notes}:${title}`;
  const includePreviews = slideKey !== lastRemoteSlideKey;
  if (includePreviews) lastRemoteSlideKey = slideKey;
  state.remoteTransport.sendState(buildRemoteHostState(slideState, timers, { includePreviews }));
}

async function closeRemoteSession({ keepModal = false, awaitEnd = true } = {}) {
  if (!keepModal) {
    state.remoteModal?.close?.();
    state.remoteModal = null;
  }
  const prevTransport = state.remoteTransport;
  state.remoteTransport = null;
  state.remoteHostSession = null;
  lastRemoteSlideKey = '';
  latestRemoteDevices = [];
  presenterConsole?.setRemoteStatus(0, 0);
  if (prevTransport) {
    if (awaitEnd) {
      await prevTransport.endSession().catch(() => {});
    } else {
      prevTransport.endSession().catch(() => {});
    }
  }
}

// --- Lazy-Loaded View Renderer ---
async function renderActivePage() {
  const container = document.getElementById(state.currentPage);
  if (!container) return;

  if (state.currentPage === 'dashboardPage') {
    const analyticsSummary = aggregateAnalytics(state.sessions, state.presentations.length, state.rehearsals);
    renderDashboardView(container, {
      user: state.user,
      presentations: state.presentations,
      sessions: state.sessions,
      rehearsals: state.rehearsals,
      analyticsSummary,
      aiStatus: state.aiStatus,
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
    const { renderLibraryView } = await import('./components/library.js');
    if (state.currentPage !== 'presentationsPage' && state.currentPage !== 'recentPage') return;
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
      cloudError: state.cloudSyncError,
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
    const { renderAiChatView } = await import('./components/ai-chat.js');
    if (state.currentPage !== 'aiPage') return;
    renderAiChatView(container, {
      presentations: state.presentations,
      activeDeckMeta: state.activeDeckMeta,
      extractedDeck: state.extractedDeck,
      currentSlide: state.aiSlideNumber,
      messages: state.aiMessages,
      aiStatus: state.aiStatus,
      selectedProvider: state.preferences.ai_provider || 'auto',
      voiceState: voiceCtrl.getState(),
      nluDebugMode: state.nluDebugMode,
      lastNluDebug: state.lastNluDebug,
      previewZoom: state.previewZoom,
      isSending: state.aiSending,
      lastError: state.aiError,
      onSelectDeck: async id => {
        await selectDeckContext(id);
        renderActivePage();
      },
      onChangeSlide: num => {
        state.aiSlideNumber = num;
        nluEngine.updatePresentationState({
          currentSlide: num,
          currentTopic: state.extractedDeck?.slides?.[num - 1]?.title || '',
        });
        renderActivePage();
      },
      onSelectProvider: prov => handlePreferenceChange('ai_provider', prov),
      onSelectLanguage: lang => handlePreferenceChange('voice_language', lang),
      onToggleVoice: () => voiceCtrl.toggle(),
      onToggleNluDebug: () => {
        state.nluDebugMode = !state.nluDebugMode;
        renderActivePage();
      },
      onSendPrompt: (prompt, mode, includeVisual) => handleAiPrompt(prompt, mode, includeVisual, false),
      onRegenerateLast: () => {
        const lastUser = [...state.aiMessages].reverse().find(m => m.role === 'user');
        if (lastUser) {
          handleAiPrompt(lastUser.content, lastUser.mode === 'nlu' ? 'chat' : (lastUser.mode || 'chat'), lastUser.mode === 'diagram', true);
        }
      },
      onClearChat: async () => {
        nluEngine.clearConversation();
        state.lastNluDebug = null;
        if (state.activeDeckMeta && state.user) {
          await aiAssistant.clearMessages(state.activeDeckMeta.id, state.user.id);
        }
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

  if (state.currentPage === 'rehearsalPage') {
    const [{ renderRehearsalView }, { createRehearsalManager }] = await Promise.all([
      import('./components/rehearsal-view.js'),
      import('./modules/rehearsal.js'),
    ]);
    if (state.currentPage !== 'rehearsalPage') return;
    if (!rehearsalMgr) rehearsalMgr = createRehearsalManager();

    renderRehearsalView(container, {
      presentations: state.presentations,
      activeDeckMeta: state.activeDeckMeta,
      extractedDeck: state.extractedDeck,
      rehearsalSnapshot: state.rehearsalSnapshot,
      micListening: state.rehearsalMicListening,
      micSupported: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
      lastReport: state.rehearsalLastReport,
      pastRehearsals: state.rehearsals,
      onSelectDeck: async id => {
        await selectDeckContext(id);
        renderActivePage();
      },
      onStart: () => {
        if (!state.extractedDeck || !state.user) return;
        state.rehearsalLastReport = null;
        state.rehearsalSnapshot = rehearsalMgr.start({
          ownerId: state.user.id,
          deckMeta: state.activeDeckMeta,
          extractedDeck: state.extractedDeck,
          customNotesMap: state.customNotesMap,
        });
        clearInterval(rehearsalTimer);
        rehearsalTimer = setInterval(() => {
          if (!rehearsalMgr || !state.rehearsalSnapshot) return;
          state.rehearsalSnapshot = rehearsalMgr.tick();
          if (state.currentPage === 'rehearsalPage') renderActivePage();
        }, 1000);
        renderActivePage();
      },
      onTogglePause: () => {
        if (!rehearsalMgr || !state.rehearsalSnapshot) return;
        state.rehearsalSnapshot = rehearsalMgr.setPaused(!state.rehearsalSnapshot.paused);
        renderActivePage();
      },
      onStop: async () => {
        clearInterval(rehearsalTimer);
        stopRehearsalMic();
        if (!rehearsalMgr) return;
        const report = await rehearsalMgr.finish({ useAi: true });
        state.rehearsalSnapshot = null;
        state.rehearsalLastReport = report;
        if (state.user) {
          state.rehearsals = await databaseService.listRehearsalSessions(state.user.id).catch(() => []);
        }
        showToast('Rehearsal completed and report saved.', { type: 'success' });
        renderActivePage();
      },
      onChangeSlide: num => {
        if (!rehearsalMgr) return;
        state.rehearsalSnapshot = rehearsalMgr.goToSlide(num);
        renderActivePage();
      },
      onToggleMic: () => toggleRehearsalMic(),
      onTranscriptChange: (slideNum, text) => {
        if (!rehearsalMgr) return;
        state.rehearsalSnapshot = rehearsalMgr.setSlideTranscript(slideNum, text);
      },
      onDismissReport: () => {
        state.rehearsalLastReport = null;
        renderActivePage();
      },
    });
    return;
  }

  if (state.currentPage === 'analyticsPage') {
    const { renderAnalyticsView } = await import('./components/analytics-view.js');
    if (state.currentPage !== 'analyticsPage') return;
    renderAnalyticsView(container, {
      sessions: state.sessions,
      rehearsals: state.rehearsals,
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
      onExportCsv: () => {
        const csv = formatAnalyticsCsv(state.sessions, state.rehearsals);
        downloadTextFile('slidepilot-analytics-report.csv', csv, 'text/csv');
        showToast('Exported analytics CSV.', { type: 'success' });
      },
      onExportJson: () => {
        const json = JSON.stringify({
          exportedAt: new Date().toISOString(),
          summary: aggregateAnalytics(state.sessions, state.presentations.length, state.rehearsals),
          presentationSessions: state.sessions,
          rehearsalSessions: state.rehearsals,
        }, null, 2);
        downloadTextFile('slidepilot-analytics-report.json', json, 'application/json');
        showToast('Exported analytics JSON.', { type: 'success' });
      },
    });
    return;
  }

  if (state.currentPage === 'voicePage') {
    const { renderVoiceView } = await import('./components/voice-settings.js');
    if (state.currentPage !== 'voicePage') return;
    renderVoiceView(container, {
      voiceState: voiceCtrl.getState(),
      onToggleVoice: () => voiceCtrl.toggle(),
      onSubmitTextCommand: async text => {
        await voiceCtrl.submitTextCommand(text);
        renderActivePage();
      },
      onLanguageChange: lang => handlePreferenceChange('voice_language', lang),
      onTtsChange: flag => handlePreferenceChange('voice_tts', flag),
      onWakeGateChange: flag => handlePreferenceChange('wake_word', flag),
    });
    return;
  }

  if (state.currentPage === 'settingsPage') {
    const { renderSettingsView } = await import('./components/settings-view.js');
    if (state.currentPage !== 'settingsPage') return;
    renderSettingsView(container, {
      preferences: state.preferences,
      storageMode: state.storageMode,
      cloudAvailable: storageService.isCloudAvailable(),
      storageUsage: state.storageUsage,
      user: state.user,
      aiStatus: state.aiStatus,
      onPreferenceChange: handlePreferenceChange,
      onResetPreferences: async () => {
        const reset = preferencesService.resetPreferences();
        applyPreferences(reset);
        if (state.user && state.storageMode === 'cloud') {
          await preferencesService.syncPreferences({ userId: state.user.id });
        }
        showToast('Preferences reset to defaults.', { type: 'success' });
        renderActivePage();
      },
      onStorageModeChange: async mode => {
        try {
          if (mode === 'cloud' && state.user?.mode !== 'cloud') {
            if (!storageService.isCloudAvailable()) {
              throw new Error('Cloud mode requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.');
            }
            state.storageMode = setStorageMode('cloud');
            showWelcome();
            openLoginModal({
              setup: false,
              statusMessage: 'Sign in with your Supabase Cloud account to enable Cloud sync.',
            });
            return;
          }
          state.storageMode = setStorageMode(mode);
          document.querySelector('#topModeText').textContent = state.storageMode === 'cloud' ? 'Cloud Mode' : 'Local Mode';
          updateSidebarUser(sidebarEl, state.user, state.storageMode);
          await refreshLibrary();
          if (state.storageMode === 'cloud' && state.user) {
            await preferencesService.loadUserPreferences({ userId: state.user.id });
            applyPreferences(preferencesService.getAllPreferences());
          }
          showToast(`Switched to ${state.storageMode === 'cloud' ? 'Cloud Mode' : 'Local Mode'}.`, { type: 'success' });
        } catch (err) {
          showToast(err.message, { type: 'warning' });
        }
      },
      onExportBackup: async () => {
        if (!state.user) return;
        try {
          showToast('Preparing workspace backup…');
          const backup = await databaseService.exportUserData(state.user.id);
          downloadTextFile(`slidepilot-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json');
          showToast('Backup exported.', { type: 'success' });
        } catch (err) {
          showToast(err.message || 'Backup export failed.', { type: 'error' });
        }
      },
      onImportBackup: async file => {
        if (!state.user) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const result = await databaseService.importUserData(state.user.id, parsed);
          await loadAuthenticatedWorkspace();
          showToast(`Imported ${result.importedPresentations} presentation(s).`, { type: 'success' });
        } catch (err) {
          showToast(err.message || 'Invalid backup file.', { type: 'error' });
        }
      },
      onClearLocalData: async () => {
        if (!state.user) return;
        const confirmed = await showConfirmModal({
          title: 'Delete all local data?',
          message: 'This removes all local IndexedDB presentations, speaker notes, AI chats, analytics, and rehearsals for this account. Cloud data in Supabase is not deleted.',
          confirmText: 'Delete local data',
          danger: true,
        });
        if (!confirmed) return;
        await databaseService.clearUserLocalData(state.user.id);
        await loadAuthenticatedWorkspace();
        showToast('Local IndexedDB data cleared.', { type: 'success' });
      },
      onOpenAuthModal: () => {
        showWelcome();
        openLoginModal({ setup: false });
      },
      onSignOut: handleSignOut,
    });
    return;
  }

  if (state.currentPage === 'helpPage') {
    const { renderHelpCenterView } = await import('./components/help-center.js');
    if (state.currentPage !== 'helpPage') return;
    renderHelpCenterView(container);
  }
}

// --- Auth Modal Wiring ---
const loginPanel = document.querySelector('#loginPanel');
const authModeCloudBtn = document.querySelector('#authModeCloud');
const authModeLocalBtn = document.querySelector('#authModeLocal');
const authModeHintEl = document.querySelector('#authModeHint');

function syncAuthModeControls() {
  const cloudAvailable = authService.isCloudAuthAvailable();
  if (!cloudAvailable && state.storageMode === 'cloud') {
    state.storageMode = setStorageMode('local');
  }
  const isCloud = cloudAvailable && state.storageMode === 'cloud';
  if (authModeCloudBtn) {
    authModeCloudBtn.disabled = !cloudAvailable;
    authModeCloudBtn.classList.toggle('btn-primary', isCloud);
  }
  if (authModeLocalBtn) {
    authModeLocalBtn.classList.toggle('btn-primary', !isCloud);
  }
  if (authModeHintEl) {
    if (!cloudAvailable) {
      authModeHintEl.textContent = 'Supabase env vars (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not set — using Local Mode.';
    } else if (isCloud) {
      authModeHintEl.textContent = 'Cloud Mode: accounts, decks & notes sync via Supabase.';
    } else {
      authModeHintEl.textContent = 'Local Mode: account & decks stay offline in this browser.';
    }
  }
}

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
  syncAuthModeControls();
  setAuthMode(setup);
  const lastEmail = authService.getLastSignedInEmail();
  if (lastEmail && !setup) document.querySelector('#loginEmail').value = lastEmail;
  if (statusMessage) document.querySelector('#loginStatus').textContent = statusMessage;
  loginPanel.classList.remove('hidden');
  (setup ? document.querySelector('#loginName') : document.querySelector('#loginEmail')).focus();
}

authModeCloudBtn?.addEventListener('click', () => {
  if (!authService.isCloudAuthAvailable()) return;
  state.storageMode = setStorageMode('cloud');
  syncAuthModeControls();
});
authModeLocalBtn?.addEventListener('click', () => {
  state.storageMode = setStorageMode('local');
  syncAuthModeControls();
});

document.querySelector('#showLogin').addEventListener('click', () => openLoginModal({ setup: false }));
document.querySelector('#showSignUp')?.addEventListener('click', () => openLoginModal({ setup: true }));
document.querySelector('#closeLogin').addEventListener('click', () => loginPanel.classList.add('hidden'));
loginPanel.addEventListener('click', e => { if (e.target === loginPanel) loginPanel.classList.add('hidden'); });
document.querySelector('#loginModeToggle').addEventListener('click', () => setAuthMode(!state.accountSetupMode));

document.querySelector('#googleSignIn').addEventListener('click', async () => {
  const statusEl = document.querySelector('#loginStatus');
  try {
    if (authService.isCloudAuthAvailable()) {
      state.storageMode = setStorageMode('cloud');
      syncAuthModeControls();
    }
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
  statusEl.textContent = 'Signing in…';
  try {
    if (authService.isCloudAuthAvailable() && state.storageMode === 'cloud') {
      state.storageMode = setStorageMode('cloud');
      if (state.accountSetupMode) {
        const res = await authService.signUpCloud({ name, email, password });
        if (res?.needsEmailConfirmation) {
          document.querySelector('#loginPassword').value = '';
          setAuthMode(false);
          statusEl.textContent = 'Account created! Please confirm your email, then log in.';
          showToast('Verification email sent.', { type: 'success' });
          return;
        }
      } else {
        await authService.signInCloud({ email, password });
      }
    } else {
      state.storageMode = setStorageMode('local');
      if (state.accountSetupMode) await authService.signUpLocal({ name, email, password });
      else await authService.signInLocal({ email, password });
    }
    state.user = await authService.getCurrentUser();
    if (!state.user) throw new Error('Could not establish user session.');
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
  else openLoginModal({
    setup: state.storageMode === 'cloud' ? false : !authService.hasAnyLocalAccount(),
    statusMessage: 'Log in or sign up to access your workspace.',
  });
});
document.querySelector('#welcomeQuickUpload').addEventListener('click', () => {
  if (state.user) handleSignOut();
  else openLoginModal({ setup: true });
});
document.querySelector('#welcomeTheme').addEventListener('click', () => {
  const effective = preferencesService.resolveEffectiveTheme(state.preferences.theme);
  handlePreferenceChange('theme', effective === 'light' ? 'dark' : 'light');
});
document.querySelector('#setLightTheme').addEventListener('click', () => handlePreferenceChange('theme', 'light'));
document.querySelector('#setDarkTheme').addEventListener('click', () => handlePreferenceChange('theme', 'dark'));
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

window.addEventListener('keydown', async event => {
  if (event.key === 'Escape') {
    loginPanel.classList.add('hidden');
    sidebarEl.classList.remove('open');
  }

  if (state.preferences.keyboard_shortcuts_enabled === false) return;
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
    await ensureToolsLoaded();
    laserCtrl.toggle();
  } else if (key === 'd') {
    await ensureToolsLoaded();
    annotationCtrl.toggle(undefined, presentationMgr.getState().current);
  } else if (key === 's') {
    await ensureToolsLoaded();
    spotlightCtrl.toggle();
  } else if (key === 'b' && state.activeDeckMeta && state.user) {
    const slideNum = presentationMgr.getState().current || 1;
    const bookmarks = await fileManager.toggleBookmark(state.user.id, state.activeDeckMeta.id, slideNum);
    state.activeDeckMeta = { ...state.activeDeckMeta, bookmarks };
    presenterConsole?.setBookmarks(bookmarks);
  } else if (key === 'p') {
    presentationMgr.setPaused(!presentationMgr.getState().paused);
  } else if (key === 'g') {
    presenterConsole?.toggleOverviewExternal();
  }
});

async function loadAuthenticatedWorkspace() {
  if (!state.user) return;
  if (state.user.mode === 'cloud' && storageService.isCloudAvailable()) {
    state.storageMode = setStorageMode('cloud');
  } else if (state.user.mode === 'local') {
    state.storageMode = setStorageMode('local');
  }

  document.querySelector('#topModeText').textContent = state.storageMode === 'cloud' ? 'Cloud Mode' : 'Local Mode';
  renderSidebar(sidebarEl, {
    user: state.user,
    storageMode: state.storageMode,
    onNavigate: pageId => openPage(pageId),
    onBackHome: showWelcome,
    onSignOut: handleSignOut,
  });

  state.selectedReportId = null;
  state.activeDeckMeta = null;
  state.extractedDeck = null;
  state.customNotesMap = {};
  state.aiMessages = [];

  if (state.storageMode === 'cloud' && getSupabaseClient()) {
    await preferencesService.loadUserPreferences({ userId: state.user.id });
    applyPreferences(preferencesService.getAllPreferences());
  }

  const [aiStatus, sessions, rehearsals, decks, usage] = await Promise.all([
    aiService.getStatus(),
    databaseService.listAnalyticsSessions(state.user.id).catch(() => []),
    databaseService.listRehearsalSessions(state.user.id).catch(() => []),
    fileManager.list(state.user.id, state.filter).catch(() => []),
    databaseService.getStorageUsage(state.user.id).catch(() => ({ deckCount: 0, totalBytes: 0 })),
  ]);

  state.aiStatus = aiStatus;
  state.sessions = sessions;
  state.rehearsals = rehearsals;
  state.presentations = decks;
  state.storageUsage = usage;
  state.cloudSyncError = storageService.getLastError()?.message || '';
  state.loadingLibrary = false;

  if (state.cloudSyncError && state.storageMode === 'cloud') {
    showToast(state.cloudSyncError, { type: 'warning', duration: 6000 });
  }
  if (decks[0]) {
    await selectDeckContext(decks[0].id).catch(() => {});
  }
  updateWelcomeAuthUI();
  renderActivePage();
}

// --- Bootstrap ---
let authInitialized = false;

async function init() {
  applyPreferences(preferencesService.getAllPreferences());

  authService.onAuthStateChange(async (event, nextUser) => {
    if (!authInitialized) return;
    if (event === 'SIGNED_OUT' && state.user?.mode === 'cloud') {
      await handleSignOut();
      return;
    }
    if (event === 'SIGNED_IN' && nextUser && !state.user) {
      state.user = nextUser;
      loginPanel.classList.add('hidden');
      await loadAuthenticatedWorkspace();
      showDashboard();
    }
  });

  state.user = await authService.getCurrentUser();
  authInitialized = true;
  updateWelcomeAuthUI();

  if (state.user) {
    await loadAuthenticatedWorkspace();
    showDashboard();
  } else {
    showWelcome();
  }
}

init();
