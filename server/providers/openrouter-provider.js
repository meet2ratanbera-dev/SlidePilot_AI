import { BaseAIProvider } from './base-provider.js';

export function isFreeOpenRouterModel(model) {
  const clean = String(model || '').trim().toLowerCase();
  return clean === 'openrouter/free' || clean.endsWith(':free');
}

export class OpenRouterProvider extends BaseAIProvider {
  constructor({ apiKey, model = 'openrouter/free' } = {}) {
    const safeModel = isFreeOpenRouterModel(model) ? model : 'openrouter/free';
    super({
      id: 'openrouter',
      name: 'OpenRouter (Free Router)',
      model: safeModel,
      supportsVision: false,
    });
    this.apiKey = apiKey || '';
    this.requestedPaidModelRejected = Boolean(model && !isFreeOpenRouterModel(model));
  }

  isConfigured() {
    return Boolean(this.apiKey && isFreeOpenRouterModel(this.model));
  }

  buildMessages({ prompt, systemInstruction }) {
    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }
    messages.push({ role: 'user', content: prompt });
    return messages;
  }

  async generateText({ prompt, systemInstruction }) {
    if (!this.isConfigured()) {
      throw new Error('OPENROUTER_API_KEY is not configured with a free model (:free or openrouter/free).');
    }
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: this.buildMessages({ prompt, systemInstruction }),
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`OpenRouter API returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 160)}` : ''}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  async *streamText({ prompt, systemInstruction }) {
    if (!this.isConfigured()) {
      throw new Error('OPENROUTER_API_KEY is not configured with a free model (:free or openrouter/free).');
    }
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: this.buildMessages({ prompt, systemInstruction }),
      }),
    });
    if (!res.ok || !res.body) {
      const text = await this.generateText({ prompt, systemInstruction });
      if (text) yield text;
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {}
      }
    }
  }
}
