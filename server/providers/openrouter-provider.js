import { BaseAIProvider } from './base-provider.js';

export class OpenRouterProvider extends BaseAIProvider {
  constructor({ apiKey, model = 'openrouter/free' } = {}) {
    super({ id: 'openrouter', name: 'OpenRouter (Free Router)', model });
    this.apiKey = apiKey || '';
  }

  isConfigured() {
    return Boolean(this.apiKey);
  }

  buildMessages({ prompt, systemInstruction, imageBase64, imageMimeType }) {
    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }
    if (imageBase64 && imageMimeType) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${imageMimeType};base64,${imageBase64}` } },
        ],
      });
    } else {
      messages.push({ role: 'user', content: prompt });
    }
    return messages;
  }

  async generateText({ prompt, systemInstruction, imageBase64, imageMimeType }) {
    if (!this.isConfigured()) {
      throw new Error('OPENROUTER_API_KEY is not configured on the server.');
    }
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: this.buildMessages({ prompt, systemInstruction, imageBase64, imageMimeType }),
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`OpenRouter API returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 160)}` : ''}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  async *streamText({ prompt, systemInstruction, imageBase64, imageMimeType }) {
    if (!this.isConfigured()) {
      throw new Error('OPENROUTER_API_KEY is not configured on the server.');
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
        messages: this.buildMessages({ prompt, systemInstruction, imageBase64, imageMimeType }),
      }),
    });
    if (!res.ok || !res.body) {
      const text = await this.generateText({ prompt, systemInstruction, imageBase64, imageMimeType });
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
