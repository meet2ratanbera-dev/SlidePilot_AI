import { preferencesService } from '../services/preferences-service.js';
import { interpretPresentationCommand } from './command-nlp.js';
import { aiService } from '../services/ai-service.js';
import {
  createWakeWordArchitecture,
  isSpeechRecognitionSupported,
  speakText,
} from '../services/speech-service.js';

export function createVoiceController({
  onExecuteAction,
  onStatusChange,
  onCommandRecorded,
  getContext,
}) {
  let enabled = false;
  let recognition = null;
  let restartTimer = null;
  let restartAttempts = 0;
  let interimTimer = null;
  let interimCandidate = null;
  let pendingInterim = null;
  let lastAction = null;
  let lastLabel = '';
  let language = preferencesService.getPreference('voice_language') || 'en-IN';
  let ttsEnabled = preferencesService.getPreference('voice_tts') !== false;
  const wakeArch = createWakeWordArchitecture();
  wakeArch.setWakeGateEnabled(Boolean(preferencesService.getPreference('wake_word')));
  const history = [];

  function setStatus(message, isListening = enabled) {
    onStatusChange?.({
      enabled,
      listening: isListening,
      status: message,
      language,
      ttsEnabled,
      wakeGateEnabled: wakeArch.isWakeGateEnabled(),
      hasDedicatedSpotter: wakeArch.hasDedicatedSpotter(),
      history: [...history],
    });
  }

  function recordCommand({ transcript, label, actionType, success, source }) {
    history.unshift({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      transcript,
      label: label || 'Unrecognized phrase',
      actionType: actionType || 'UNKNOWN',
      success: Boolean(success),
      source,
      timestamp: new Date().toISOString(),
    });
    if (history.length > 40) history.pop();
    onCommandRecorded?.({ transcript, label, actionType, success, source });
  }

  function isFastInterimCommand(transcript, interpreted = null) {
    const phrase = String(transcript || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const command = interpreted || interpretPresentationCommand(phrase, getContext?.());
    if (!command) return false;
    const fastTypes = [
      'SLIDEPILOT_NAV',
      'SLIDEPILOT_HISTORY_BACK',
      'SLIDEPILOT_REPEAT_LAST',
      'SLIDEPILOT_ZOOM',
      'SLIDEPILOT_ZOOM_RESET',
      'SLIDEPILOT_PAN',
      'SLIDEPILOT_PAUSE',
      'SLIDEPILOT_GOTO',
    ];
    return fastTypes.includes(command.action.type);
  }

  async function processTranscript(rawTranscript, { interim = false } = {}) {
    let transcript = String(rawTranscript || '').trim();
    if (!transcript) return;

    if (wakeArch.isWakeGateEnabled()) {
      if (!wakeArch.matchesWakePhrase(transcript)) {
        if (!interim) setStatus(`Waiting for “Hey SlidePilot” (heard: “${transcript}”)`, true);
        return;
      }
      transcript = wakeArch.stripWakePhrase(transcript);
      if (!transcript) {
        if (!interim) setStatus('Wake phrase detected. Say your command…', true);
        return;
      }
    }

    const ctx = getContext?.() || {};
    let interpreted = interpretPresentationCommand(transcript, ctx);

    if (!interim && pendingInterim) {
      const same = interpreted && JSON.stringify(interpreted.action) === pendingInterim.key;
      const recent = Date.now() - pendingInterim.at < 3000;
      pendingInterim = null;
      if (same && recent) return;
    }

    if (!interim) {
      clearTimeout(interimTimer);
      interimCandidate = null;
    }

    let source = 'regex';
    if (!interpreted && !interim) {
      setStatus(`Understanding “${transcript}”…`, true);
      const aiMatch = await aiService.classifyVoiceIntent({
        transcript,
        currentSlide: ctx.currentSlide,
        totalSlides: ctx.totalSlides,
        isPaused: ctx.isPaused,
      });
      if (aiMatch) {
        interpreted = aiMatch;
        source = 'ai';
      }
    }

    if (!interpreted) {
      if (!interim) {
        recordCommand({ transcript, label: 'Not recognized', success: false, source: 'none' });
        setStatus(`Heard “${transcript}” · try “next slide”, “go to slide 5”, or “explain this slide”.`, true);
      }
      return;
    }

    if (interpreted.action.type === 'SLIDEPILOT_REPEAT_LAST') {
      if (lastAction) {
        onExecuteAction?.(lastAction);
        recordCommand({ transcript, label: `Repeat: ${lastLabel}`, actionType: lastAction.type, success: true, source });
        if (ttsEnabled) {
          speakText(`Repeating ${lastLabel}`, {
            lang: language,
            rate: preferencesService.getPreference('voice_rate'),
            volume: preferencesService.getPreference('voice_volume'),
          });
        }
        setStatus(`Heard “${transcript}” · repeating ${lastLabel}.`, true);
      } else {
        setStatus(`Heard “${transcript}” · no earlier command to repeat.`, true);
      }
      return;
    }

    lastAction = structuredClone(interpreted.action);
    lastLabel = interpreted.label;
    onExecuteAction?.(interpreted.action);
    recordCommand({
      transcript,
      label: interpreted.label,
      actionType: interpreted.action.type,
      success: true,
      source,
    });

    if (ttsEnabled && interpreted.spoken) {
      speakText(interpreted.spoken, {
        lang: language,
        rate: preferencesService.getPreference('voice_rate'),
        volume: preferencesService.getPreference('voice_volume'),
      });
    }
    setStatus(`Heard “${transcript}” · ${interpreted.label}.`, true);
  }

  function handleInterim(transcript) {
    const clean = wakeArch.isWakeGateEnabled() && wakeArch.matchesWakePhrase(transcript)
      ? wakeArch.stripWakePhrase(transcript)
      : transcript;
    if (wakeArch.isWakeGateEnabled() && !wakeArch.matchesWakePhrase(transcript)) return;

    const interpreted = interpretPresentationCommand(clean, getContext?.());
    if (!interpreted || !isFastInterimCommand(clean, interpreted)) return;

    const key = JSON.stringify(interpreted.action);
    if (pendingInterim?.key === key && Date.now() - pendingInterim.at < 3000) return;
    if (interimCandidate?.key === key) return;

    clearTimeout(interimTimer);
    interimCandidate = { key, phrase: clean };
    interimTimer = setTimeout(() => {
      if (!enabled || interimCandidate?.key !== key) return;
      pendingInterim = { key, at: Date.now() };
      interimCandidate = null;
      processTranscript(transcript, { interim: true });
    }, 110);
  }

  function scheduleRestart(activeRec) {
    if (!enabled || recognition !== activeRec) return;
    clearTimeout(restartTimer);
    const delay = Math.min(4000, 350 * (2 ** restartAttempts));
    restartAttempts = Math.min(restartAttempts + 1, 4);
    setStatus('Voice connection interrupted · reconnecting…', true);
    restartTimer = setTimeout(() => {
      if (!enabled || recognition !== activeRec) return;
      try {
        activeRec.start();
      } catch {
        scheduleRestart(activeRec);
      }
    }, delay);
  }

  function start() {
    if (enabled) return;
    if (!isSpeechRecognitionSupported()) {
      setStatus('This browser does not support Web Speech recognition. Try Chrome or Edge.', false);
      return;
    }

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    enabled = true;
    restartAttempts = 0;
    setStatus(`Starting voice controls (${language})…`, true);

    try {
      const rec = new Recognition();
      recognition = rec;
      rec.lang = language;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      rec.onstart = () => {
        restartAttempts = 0;
        setStatus(`Listening (${language})${wakeArch.isWakeGateEnabled() ? ' · Say “Hey SlidePilot”' : ''}`, true);
      };

      rec.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcripts = Array.from({ length: result.length }, (_, idx) => result[idx]?.transcript?.trim()).filter(Boolean);
          if (result.isFinal) {
            const best = transcripts.find(t => interpretPresentationCommand(wakeArch.stripWakePhrase(t), getContext?.()));
            processTranscript(best || transcripts[0], { interim: false });
          } else {
            const fast = transcripts.find(t => isFastInterimCommand(wakeArch.stripWakePhrase(t)));
            if (fast || transcripts[0]) handleInterim(fast || transcripts[0]);
          }
        }
      };

      rec.onerror = event => {
        if (event.error === 'no-speech') return;
        const fatal = ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'];
        if (fatal.includes(event.error)) {
          enabled = false;
          clearTimeout(restartTimer);
          const msg = event.error === 'audio-capture'
            ? 'No microphone detected. Connect a microphone and try again.'
            : event.error === 'language-not-supported'
              ? `Language ${language} is not supported by this browser.`
              : 'Microphone access blocked. Allow microphone permission in browser settings.';
          setStatus(msg, false);
        } else {
          setStatus(`Voice warning (${event.error}) · reconnecting…`, true);
        }
      };

      rec.onend = () => {
        if (!enabled || recognition !== rec) return;
        scheduleRestart(rec);
      };

      rec.start();
    } catch (err) {
      enabled = false;
      recognition = null;
      setStatus(err?.message || 'Could not start voice recognition.', false);
    }
  }

  function stop() {
    enabled = false;
    restartAttempts = 0;
    clearTimeout(restartTimer);
    clearTimeout(interimTimer);
    interimCandidate = null;
    pendingInterim = null;
    try { recognition?.abort(); } catch {}
    recognition = null;
    setStatus('Voice controls are off.', false);
  }

  return {
    start,
    stop,
    toggle: () => (enabled ? stop() : start()),
    isEnabled: () => enabled,
    setLanguage(nextLang) {
      language = preferencesService.setPreference('voice_language', nextLang || 'en-IN');
      if (enabled) {
        stop();
        start();
      } else {
        setStatus('Voice language updated.', false);
      }
    },
    setTtsEnabled(flag) {
      ttsEnabled = preferencesService.setPreference('voice_tts', Boolean(flag));
      setStatus(enabled ? `Listening (${language})` : 'Voice feedback preference saved.', enabled);
    },
    setWakeGateEnabled(flag) {
      const next = preferencesService.setPreference('wake_word', Boolean(flag));
      wakeArch.setWakeGateEnabled(next);
      setStatus(enabled ? `Listening (${language})` : 'Wake-word setting updated.', enabled);
    },
    getState: () => ({
      enabled,
      language,
      ttsEnabled,
      wakeGateEnabled: wakeArch.isWakeGateEnabled(),
      hasDedicatedSpotter: wakeArch.hasDedicatedSpotter(),
      history: [...history],
    }),
    getWakeWordArchitecture: () => wakeArch,
  };
}
