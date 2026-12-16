export const aiService = {
  async getStatus() {
    try {
      const res = await fetch('/api/ai/status');
      if (!res.ok) return { configured: false, activeProvider: 'gemini', activeModel: 'gemini-4-hydrogen' };
      return await res.json();
    } catch {
      return { configured: false, offline: true, activeProvider: 'gemini', activeModel: 'gemini-4-hydrogen' };
    }
  },

  async streamChat({ message, mode = 'chat', context, history = [], imageBase64 = null, imageMimeType = null, onDelta }) {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, mode, context, history, imageBase64, imageMimeType, stream: true }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `AI request failed (${res.status})`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      const data = await res.json();
      if (data.text) onDelta?.(data.text);
      return data.text || '';
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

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
      }
    }
    return fullText;
  },

  async generateSpeakerNotes({ presentationName, slide, nextSlide }) {
    const res = await fetch('/api/ai/speaker-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presentationName, slide, nextSlide }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not generate speaker notes.');
    return data.notes || '';
  },

  async classifyVoiceIntent({ transcript, currentSlide, totalSlides, isPaused }) {
    try {
      const res = await fetch('/api/ai/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, currentSlide, totalSlides, isPaused }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.match || null;
    } catch {
      return null;
    }
  },

  async generateAnalyticsRecommendations(report) {
    const res = await fetch('/api/ai/analytics-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not generate AI recommendations.');
    return data.recommendations || '';
  },
};
