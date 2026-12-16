import { authService } from './auth-service.js';
import { preferencesService } from './preferences-service.js';
import { buildLocalExtractiveReply, buildLocalSpeakerNotes } from '../modules/local-ai-fallback.js';

async function buildApiHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const token = await authService.getAccessToken().catch(() => null);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function getAiPrefs() {
  const prefs = preferencesService.getAllPreferences();
  return {
    provider: prefs.ai_provider && prefs.ai_provider !== 'auto' ? prefs.ai_provider : undefined,
    style: prefs.ai_response_style || 'balanced',
    stream: prefs.ai_streaming !== false,
  };
}

export const aiService = {
  async getStatus() {
    try {
      const res = await fetch('/api/ai/status');
      if (!res.ok) return { configured: false, activeProvider: 'local-fallback', activeModel: 'extractive-bm25' };
      return await res.json();
    } catch {
      return { configured: false, offline: true, activeProvider: 'local-fallback', activeModel: 'extractive-bm25' };
    }
  },

  async streamChat({
    message,
    mode = 'chat',
    context,
    history = [],
    responseLanguage = '',
    imageBase64 = null,
    imageMimeType = null,
    providerOverride = null,
    onDelta,
  }) {
    const aiPrefs = getAiPrefs();
    const headers = await buildApiHeaders();

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message,
          mode,
          context,
          history,
          responseLanguage,
          imageBase64,
          imageMimeType,
          provider: providerOverride || aiPrefs.provider,
          style: aiPrefs.style,
          stream: aiPrefs.stream,
        }),
      });

      if (res.status === 503 || res.status === 502 || res.status === 401) {
        const localText = buildLocalExtractiveReply({ message, mode, context });
        onDelta?.(localText);
        return { text: localText, provider: 'local-fallback', model: 'extractive-bm25', isLocalFallback: true };
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `AI request failed (${res.status})`);
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream') || !res.body) {
        const data = await res.json();
        if (data.text) onDelta?.(data.text);
        return {
          text: data.text || '',
          provider: data.provider || 'ai',
          model: data.model || '',
          visionUsed: Boolean(data.visionUsed),
        };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let meta = { provider: 'ai', model: '', visionUsed: false, usedFallback: false };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          const payload = JSON.parse(jsonStr);
          if (payload.error) throw new Error(payload.error);
          if (payload.delta) {
            fullText += payload.delta;
            onDelta?.(fullText);
          }
          if (payload.done) {
            meta = {
              provider: payload.provider || 'ai',
              model: payload.model || '',
              visionUsed: Boolean(payload.visionUsed),
              usedFallback: Boolean(payload.usedFallback),
            };
          }
        }
      }
      return { text: fullText, ...meta };
    } catch (err) {
      if (err instanceof TypeError || /failed to fetch|network/i.test(err?.message || '')) {
        const localText = buildLocalExtractiveReply({ message, mode, context });
        onDelta?.(localText);
        return { text: localText, provider: 'local-fallback', model: 'extractive-bm25', isLocalFallback: true };
      }
      throw err;
    }
  },

  async generateSpeakerNotes({ presentationName, slide, nextSlide, style = 'short' }) {
    const aiPrefs = getAiPrefs();
    const headers = await buildApiHeaders();
    try {
      const res = await fetch('/api/ai/speaker-notes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          presentationName,
          slide,
          nextSlide,
          style,
          provider: aiPrefs.provider,
        }),
      });
      if (res.status === 503 || res.status === 502 || res.status === 401) {
        return buildLocalSpeakerNotes({ slide, nextSlide, style });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate speaker notes.');
      return data.notes || '';
    } catch (err) {
      if (err instanceof TypeError) {
        return buildLocalSpeakerNotes({ slide, nextSlide, style });
      }
      throw err;
    }
  },

  async classifyVoiceIntent({ transcript, currentSlide, totalSlides, isPaused, language = '', recentContext = [] }) {
    try {
      const headers = await buildApiHeaders();
      const res = await fetch('/api/ai/intent', {
        method: 'POST',
        headers,
        body: JSON.stringify({ transcript, currentSlide, totalSlides, isPaused, language, recentContext }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.match || null;
    } catch {
      return null;
    }
  },

  async generateAnalyticsRecommendations(report) {
    const headers = await buildApiHeaders();
    const res = await fetch('/api/ai/analytics-report', {
      method: 'POST',
      headers,
      body: JSON.stringify({ report }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not generate AI recommendations.');
    return data.recommendations || '';
  },

  async generateRehearsalFeedback(report) {
    const headers = await buildApiHeaders();
    try {
      const res = await fetch('/api/ai/rehearsal-feedback', {
        method: 'POST',
        headers,
        body: JSON.stringify(report),
      });
      if (res.status === 503 || res.status === 502 || res.status === 401) {
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      return data.suggestions || null;
    } catch {
      return null;
    }
  },
};
