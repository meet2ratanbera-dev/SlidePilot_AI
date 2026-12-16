import { MESSAGE_TYPES } from '../utils/constants.js';

export function createPresentationManager({
  onStateChange,
  onPausedChange,
  onFindResult,
  onClosed,
  onTimerTick,
  onTimeWarning,
  onScreenInfo,
  onError,
}) {
  let presenterWindow = null;
  let activeFile = null;
  let activeDeckId = null;
  let currentState = {
    current: 1,
    total: 0,
    title: '',
    notes: '',
    paused: false,
    screenMode: 'normal',
  };

  // Timer state
  let timerInterval = null;
  let totalElapsedSec = 0;
  let slideElapsedSec = 0;
  let timerPaused = false;
  let targetMinutes = 0;
  let warningSent80 = false;
  let warningSent100 = false;

  function sameOrigin(event) {
    if (event.source !== presenterWindow) return false;
    if (window.location.origin !== 'null' && event.origin !== window.location.origin) return false;
    return true;
  }

  function targetOrigin() {
    return window.location.origin === 'null' ? '*' : window.location.origin;
  }

  function postToProjector(payload, transfer = []) {
    if (!presenterWindow || presenterWindow.closed) return false;
    presenterWindow.postMessage(payload, targetOrigin(), transfer);
    return true;
  }

  function startTimerLoop() {
    stopTimerLoop();
    timerInterval = setInterval(() => {
      if (presenterWindow && presenterWindow.closed) {
        endPresentation(false);
        return;
      }
      if (!timerPaused && !currentState.paused) {
        totalElapsedSec += 1;
        slideElapsedSec += 1;
        if (targetMinutes > 0) {
          const targetSec = targetMinutes * 60;
          if (!warningSent80 && totalElapsedSec >= targetSec * 0.8 && totalElapsedSec < targetSec) {
            warningSent80 = true;
            onTimeWarning?.(`80% of your ${targetMinutes}m target time has elapsed.`);
          } else if (!warningSent100 && totalElapsedSec >= targetSec) {
            warningSent100 = true;
            onTimeWarning?.(`Target presentation duration (${targetMinutes}m) reached.`);
          }
        }
        onTimerTick?.(getTimers());
      }
    }, 1000);
  }

  function stopTimerLoop() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function getTimers() {
    return {
      totalElapsedSec,
      slideElapsedSec,
      timerPaused,
      targetMinutes,
    };
  }

  window.addEventListener('message', async event => {
    if (!sameOrigin(event)) return;
    const data = event.data;
    if (!data?.type) return;

    if (data.type === MESSAGE_TYPES.READY && activeFile) {
      try {
        const bytes = await activeFile.arrayBuffer();
        postToProjector({ type: MESSAGE_TYPES.FILE, name: activeFile.name, bytes }, [bytes]);
      } catch (err) {
        onError?.(err.message || 'Could not transfer presentation to projector window.');
      }
      return;
    }

    if (data.type === MESSAGE_TYPES.STATE) {
      const slideChanged = data.current !== currentState.current;
      currentState = {
        ...currentState,
        current: data.current,
        total: data.total,
        title: data.title || `Slide ${data.current}`,
        notes: data.notes || '',
      };
      if (slideChanged) {
        slideElapsedSec = 0;
        onTimerTick?.(getTimers());
      }
      onStateChange?.({ ...currentState });
      return;
    }

    if (data.type === MESSAGE_TYPES.PAUSED) {
      currentState.paused = Boolean(data.paused);
      onPausedChange?.(currentState.paused);
      return;
    }

    if (data.type === MESSAGE_TYPES.FIND_RESULT) {
      onFindResult?.(data);
      return;
    }

    if (data.type === MESSAGE_TYPES.CLOSED) {
      endPresentation(false);
    }
  });

  async function startPresentation(file, deckId) {
    if (!file) throw new Error('Select a presentation file first.');
    activeFile = file;
    activeDeckId = deckId || null;

    presenterWindow = window.open('present.html', 'slidepilot-presenter', 'popup=yes,width=1280,height=820');
    if (!presenterWindow) {
      throw new Error('Allow pop-ups for SlidePilot AI to open the projector display window.');
    }

    totalElapsedSec = 0;
    slideElapsedSec = 0;
    timerPaused = false;
    warningSent80 = false;
    warningSent100 = false;
    currentState = { current: 1, total: 0, title: file.name, notes: '', paused: false, screenMode: 'normal' };
    startTimerLoop();

    if ('getScreenDetails' in window) {
      try {
        const details = await window.getScreenDetails();
        const externalScreen = details.screens.find(screen => !screen.isPrimary);
        if (externalScreen && presenterWindow && !presenterWindow.closed) {
          presenterWindow.moveTo(externalScreen.availLeft, externalScreen.availTop);
          presenterWindow.resizeTo(externalScreen.availWidth, externalScreen.availHeight);
          onScreenInfo?.('Projector window automatically placed on external display.');
        } else {
          onScreenInfo?.('Single screen detected. Drag projector window to secondary screen when connected.');
        }
      } catch {
        onScreenInfo?.('Move the presentation window to your projector, then press F for fullscreen.');
      }
    } else {
      onScreenInfo?.('Move the presentation window to your projector, then press F for fullscreen.');
    }
  }

  function endPresentation(closeWindow = true) {
    stopTimerLoop();
    const summary = {
      deckId: activeDeckId,
      totalElapsedSec,
      currentSlide: currentState.current,
      totalSlides: currentState.total,
    };
    if (closeWindow && presenterWindow && !presenterWindow.closed) {
      presenterWindow.close();
    }
    presenterWindow = null;
    currentState.paused = false;
    onClosed?.(summary);
    return summary;
  }

  return {
    startPresentation,
    endPresentation,
    isPresenting: () => Boolean(presenterWindow && !presenterWindow.closed),
    getState: () => ({ ...currentState }),
    getTimers,
    toggleTimerPause() {
      timerPaused = !timerPaused;
      onTimerTick?.(getTimers());
      return timerPaused;
    },
    setTargetMinutes(minutes) {
      targetMinutes = Math.max(0, Math.min(240, Number(minutes) || 0));
      warningSent80 = false;
      warningSent100 = false;
      onTimerTick?.(getTimers());
    },
    sendAction(action) {
      return postToProjector(action);
    },
    nextSlide: () => postToProjector({ type: MESSAGE_TYPES.NAV, delta: 1 }),
    previousSlide: () => postToProjector({ type: MESSAGE_TYPES.NAV, delta: -1 }),
    goToSlide: page => postToProjector({ type: MESSAGE_TYPES.GOTO, page }),
    historyBack: () => postToProjector({ type: MESSAGE_TYPES.HISTORY_BACK }),
    zoomBy: value => postToProjector({ type: MESSAGE_TYPES.ZOOM, value }),
    resetZoom: () => postToProjector({ type: MESSAGE_TYPES.ZOOM_RESET }),
    panBy: (x, y) => postToProjector({ type: MESSAGE_TYPES.PAN, x, y }),
    focusImage: page => postToProjector({ type: MESSAGE_TYPES.FOCUS_IMAGE, page }),
    findSlide: query => postToProjector({ type: MESSAGE_TYPES.FIND_SLIDE, query }),
    setPaused: paused => postToProjector({ type: MESSAGE_TYPES.PAUSE, paused }),
    setScreenMode: mode => {
      const cleanMode = ['black', 'white'].includes(mode) ? mode : 'normal';
      currentState.screenMode = cleanMode;
      postToProjector({ type: MESSAGE_TYPES.SCREEN_MODE, mode: cleanMode });
      onStateChange?.({ ...currentState });
    },
    sendLaser: laserState => postToProjector({ type: MESSAGE_TYPES.LASER, ...laserState }),
    sendAnnotation: annotationState => postToProjector({ type: MESSAGE_TYPES.ANNOTATION, ...annotationState }),
    sendSpotlight: spotlightState => postToProjector({ type: MESSAGE_TYPES.SPOTLIGHT, ...spotlightState }),
  };
}
