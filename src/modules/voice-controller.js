import { preferencesService } from '../services/preferences-service.js';
import { interpretNaturalCommand } from './command-nlp.js';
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
  nluEngine = null,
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
  let lastNluMeta = null;
  let fallbackNotice = '';
  let processing = false;
  let language = preferencesService.getPreference('voice_language') || 'en-IN';
  let ttsEnabled = preferencesService.getPreference('voice_tts') !== false;
  const wakeArch = createWakeWordArchitecture();
  wakeArch.setWakeGateEnabled(Boolean(preferencesService.getPreference('wake_word')));
  const history = [];

  function setStatus(message, isListening = enabled) {
    onStatusChange?.({
      enabled,
      listening: isListening,
      processing,
      status: message,
      fallbackNotice,
      language,
      ttsEnabled,
      wakeGateEnabled: wakeArch.isWakeGateEnabled(),
      hasDedicatedSpotter: wakeArch.hasDedicatedSpotter(),
      lastNlu: lastNluMeta,
      executionLogs: nluEngine?.getExecutionLogs?.() || [],
      history: [...history],
    });
  }

  function recordCommand({
    transcript,
    label,
    actionType,
    success,
    source,
    intent = null,
    confidence = null,
    languageCode = '',
    responseText = '',
  }) {
    history.unshift({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      transcript,
      label: label || 'Unrecognized phrase',
      actionType: actionType || 'UNKNOWN',
      intent: intent || actionType || 'UNKNOWN',
      confidence,
      language: languageCode || language,
      responseText,
      success: Boolean(success),
      source,
      timestamp: new Date().toISOString(),
    });
    if (history.length > 40) history.pop();
    onCommandRecorded?.({ transcript, label, actionType, success, source, intent, confidence });
  }

  function isFastInterimCommand(transcript, interpreted = null) {
    const phrase = String(transcript || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const command = interpreted || interpretNaturalCommand(phrase, getContext?.());
    if (!command?.matched || command.isMultiStep) return false;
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

  function speakShortFeedback(text, detectedLang = '') {
    if (!ttsEnabled || !text) return;
    // Guard: avoid reading multi-paragraph AI essays automatically unless concise
    const trimmed = String(text).trim();
    if (!trimmed || trimmed.length > 260) return;
    const speechLocale =
      detectedLang === 'hi' || detectedLang === 'hinglish'
        ? 'hi-IN'
        : detectedLang === 'bn' || detectedLang === 'bn-en'
          ? 'bn-IN'
          : language;
    speakText(trimmed, {
      lang: speechLocale,
      rate: preferencesService.getPreference('voice_rate'),
      volume: preferencesService.getPreference('voice_volume'),
    });
  }

  async function processTranscript(rawTranscript, { interim = false, inputType = 'voice' } = {}) {
    let transcript = String(rawTranscript || '').trim();
    if (!transcript) return null;

    if (inputType === 'voice' && wakeArch.isWakeGateEnabled()) {
      if (!wakeArch.matchesWakePhrase(transcript)) {
        if (!interim) setStatus(`Waiting for “Hey SlidePilot” (heard: “${transcript}”)`, true);
        return null;
      }
      transcript = wakeArch.stripWakePhrase(transcript);
      if (!transcript) {
        if (!interim) setStatus('Wake phrase detected. Say your command…', true);
        return null;
      }
    }

    const ctx = getContext?.() || {};
    const fastInterp = interpretNaturalCommand(transcript, { ...ctx, preferredLanguage: language });

    if (!interim && pendingInterim) {
      const same = fastInterp.matched && JSON.stringify(fastInterp.action) === pendingInterim.key;
      const recent = Date.now() - pendingInterim.at < 3000;
      pendingInterim = null;
      if (same && recent) return null;
    }

    if (!interim) {
      clearTimeout(interimTimer);
      interimCandidate = null;
    }

    // Use unified NLU pipeline for final voice & manual text utterances
    if (nluEngine && !interim) {
      processing = true;
      setStatus(`Understanding “${transcript}”…`, enabled);
      try {
        const result = await nluEngine.processInput(transcript, {
          inputType,
          allowAiIntentFallback: true,
          allowGeneralQuestion: inputType === 'text',
          execute: true,
        });
        const cls = result.classification;
        lastNluMeta = {
          intent: cls.intent,
          category: cls.category,
          confidence: cls.confidence,
          language: cls.language?.label || cls.language?.code,
          source: cls.source,
          planStatus: result.plan?.status,
          latencyMs: result.latencyMs,
        };

        if (result.plan?.status === 'execute') {
          const ok = result.executedOutcomes.every(o => o.ok !== false);
          const primaryAct = result.plan.actions[0];
          if (primaryAct && primaryAct.type !== 'SLIDEPILOT_REPEAT_LAST') {
            lastAction = structuredClone(primaryAct);
            lastLabel = cls.intent;
          }
          recordCommand({
            transcript,
            label: result.responseText || cls.intent,
            actionType: result.plan.actions.map(a => a.type).join(' + '),
            intent: cls.intent,
            confidence: cls.confidence,
            languageCode: cls.language?.code,
            responseText: result.responseText,
            success: ok,
            source: cls.source,
          });
          speakShortFeedback(result.spokenText || result.responseText, cls.language?.code);
          processing = false;
          setStatus(`“${transcript}” → ${result.responseText}`, enabled);
          return result;
        }

        if (['clarify', 'confirm', 'reply', 'negated', 'cancelled', 'boundary', 'invalid', 'blocked'].includes(result.plan?.status)) {
          recordCommand({
            transcript,
            label: result.responseText,
            actionType: result.plan.status.toUpperCase(),
            intent: cls.intent,
            confidence: cls.confidence,
            languageCode: cls.language?.code,
            responseText: result.responseText,
            success: ['clarify', 'confirm', 'reply', 'negated', 'cancelled'].includes(result.plan.status),
            source: cls.source,
          });
          speakShortFeedback(result.spokenText || result.responseText, cls.language?.code);
          processing = false;
          setStatus(result.responseText, enabled);
          return result;
        }

        recordCommand({
          transcript,
          label: 'Not recognized',
          intent: cls.intent,
          confidence: cls.confidence,
          languageCode: cls.language?.code,
          responseText: result.responseText,
          success: false,
          source: 'none',
        });
        processing = false;
        setStatus(`Heard “${transcript}” · try natural phrasing like “move forward”, “explain slide 4”, or ask a question.`, enabled);
        return result;
      } finally {
        processing = false;
      }
    }

    // Fast interim or standalone fallback path
    let interpreted = fastInterp.matched ? fastInterp : null;
    let source = 'nlu';

    if (!interpreted && !interim) {
      setStatus(`Understanding “${transcript}”…`, true);
      const aiMatch = await aiService.classifyVoiceIntent({
        transcript,
        currentSlide: ctx.currentSlide,
        totalSlides: ctx.totalSlides,
        isPaused: ctx.isPaused,
        language,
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
      return null;
    }

    if (interpreted.action.type === 'SLIDEPILOT_REPEAT_LAST') {
      if (lastAction) {
        onExecuteAction?.(lastAction);
        recordCommand({ transcript, label: `Repeat: ${lastLabel}`, actionType: lastAction.type, success: true, source });
        speakShortFeedback(`Repeating ${lastLabel}`);
        setStatus(`Heard “${transcript}” · repeating ${lastLabel}.`, true);
      } else {
        setStatus(`Heard “${transcript}” · no earlier command to repeat.`, true);
      }
      return null;
    }

    lastAction = structuredClone(interpreted.action);
    lastLabel = interpreted.label;
    const actionsToRun = interpreted.actions?.length ? interpreted.actions : [interpreted.action];
    for (const act of actionsToRun) {
      await onExecuteAction?.(act);
    }

    recordCommand({
      transcript,
      label: interpreted.label,
      actionType: interpreted.action.type,
      intent: interpreted.nlu?.intent,
      confidence: interpreted.nlu?.confidence,
      languageCode: interpreted.nlu?.language?.code,
      success: true,
      source,
    });

    speakShortFeedback(interpreted.spoken, interpreted.nlu?.language?.code);
    setStatus(`Heard “${transcript}” · ${interpreted.label}.`, true);
    return null;
  }

  function handleInterim(transcript) {
    const clean = wakeArch.isWakeGateEnabled() && wakeArch.matchesWakePhrase(transcript)
      ? wakeArch.stripWakePhrase(transcript)
      : transcript;
    if (wakeArch.isWakeGateEnabled() && !wakeArch.matchesWakePhrase(transcript)) return;

    const interpreted = interpretNaturalCommand(clean, { ...(getContext?.() || {}), preferredLanguage: language });
    if (!interpreted.matched || !isFastInterimCommand(clean, interpreted)) return;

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
    fallbackNotice = '';
    if (!isSpeechRecognitionSupported()) {
      fallbackNotice = 'Web Speech API is unavailable in this browser. Type your natural language requests directly in the Assistant or Voice Command box.';
      setStatus(fallbackNotice, false);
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
        fallbackNotice = '';
        setStatus(`Listening (${language})${wakeArch.isWakeGateEnabled() ? ' · Say “Hey SlidePilot”' : ''}`, true);
      };

      rec.onresult = event => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcripts = Array.from({ length: result.length }, (_, idx) => result[idx]?.transcript?.trim()).filter(Boolean);
          if (result.isFinal) {
            const best = transcripts.find(t => interpretNaturalCommand(wakeArch.stripWakePhrase(t), { ...(getContext?.() || {}), preferredLanguage: language }).matched);
            processTranscript(best || transcripts[0], { interim: false, inputType: 'voice' });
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
            ? 'No microphone detected. Connect a microphone or use text input below.'
            : event.error === 'language-not-supported'
              ? `Speech recognition for ${language} is not supported in this browser. Switch language to en-IN or type directly in Hindi/Bengali/mixed text.`
              : 'Microphone access blocked. Allow microphone permission in browser settings or use text input.';
          if (event.error === 'language-not-supported') {
            fallbackNotice = msg;
          }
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
    submitTextCommand: text => processTranscript(text, { interim: false, inputType: 'text' }),
    isEnabled: () => enabled,
    setLanguage(nextLang) {
      language = preferencesService.setPreference('voice_language', nextLang || 'en-IN');
      fallbackNotice = '';
      nluEngine?.updatePresentationState?.({ preferredLanguage: language });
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
      processing,
      fallbackNotice,
      language,
      ttsEnabled,
      wakeGateEnabled: wakeArch.isWakeGateEnabled(),
      hasDedicatedSpotter: wakeArch.hasDedicatedSpotter(),
      lastNlu: lastNluMeta,
      executionLogs: nluEngine?.getExecutionLogs?.() || [],
      history: [...history],
    }),
    getWakeWordArchitecture: () => wakeArch,
  };
}
