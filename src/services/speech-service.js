export function isSpeechRecognitionSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakText(text, { lang = 'en-IN', rate = 1.04, volume = 1 } = {}) {
  if (!isSpeechSynthesisSupported() || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.lang = lang;
    utterance.rate = Math.max(0.5, Math.min(2, Number(rate) || 1.04));
    utterance.volume = Math.max(0, Math.min(1, Number(volume) ?? 1));
    window.speechSynthesis.speak(utterance);
  } catch {
    // Gracefully ignore restricted TTS contexts
  }
}

export function stopSpeaking() {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {}
}

/**
 * Wake-word architecture adapter.
 *
 * Ordinary browser Web Speech API (`SpeechRecognition`) streams cloud/browser ASR
 * and frequently stops on silence or network drops, so it cannot guarantee reliable
 * low-power always-on wake-word detection on its own.
 *
 * This module defines a clean wake-word engine interface:
 * 1) Dedicated Keyword Spotter hook (`registerCustomSpotter` for Porcupine/WASM KWS)
 * 2) Manual listening mode (default, reliable fallback)
 * 3) Optional "wake phrase prefix gate" when user explicitly enables wake-word gating
 *    during an active SpeechRecognition session ("Hey SlidePilot ...").
 */
export function createWakeWordArchitecture() {
  let customSpotter = null;
  let wakeGateEnabled = false;

  return {
    registerCustomSpotter(spotter) {
      // Expected shape: { start(onWake), stop(), name }
      customSpotter = spotter;
    },
    hasDedicatedSpotter: () => Boolean(customSpotter),
    isWakeGateEnabled: () => wakeGateEnabled,
    setWakeGateEnabled(enabled) {
      wakeGateEnabled = Boolean(enabled);
      return wakeGateEnabled;
    },
    matchesWakePhrase(transcript) {
      return /\b(?:hey\s+)?slide\s*pilot\b/i.test(String(transcript || ''));
    },
    stripWakePhrase(transcript) {
      return String(transcript || '').replace(/\b(?:hey\s+)?slide\s*pilot[,:\s]*/ig, '').trim();
    },
    async startDedicatedSpotter(onWake) {
      if (!customSpotter) return false;
      await customSpotter.start(onWake);
      return true;
    },
    async stopDedicatedSpotter() {
      await customSpotter?.stop?.();
    },
  };
}
