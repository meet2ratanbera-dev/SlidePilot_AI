import { BaseAIProvider } from './base-provider.js';

export class OllamaProvider extends BaseAIProvider {
  constructor({ enabled = false, baseUrl = 'http://127.0.0.1:11434', model = 'llama3.2' } = {}) {
    super({ id: 'ollama', name: 'Ollama (Free Local)', model });
    this.enabled = Boolean(enabled);
    this.baseUrl = String(baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  }

  isConfigured() {
    return this.enabled;
  }

  async generateText({ prompt, systemInstruction }) {
    if (!this.isConfigured()) {
      throw new Error('Ollama is disabled. Set OLLAMA_ENABLED=true in .env to use local free models.');
    }
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        messages: [
          ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Ollama returned HTTP ${res.status}. Ensure Ollama is running locally.`);
    }
    const data = await res.json();
    return data.message?.content || '';
  }

  async *streamText({ prompt, systemInstruction }) {
    if (!this.isConfigured()) {
      throw new Error('Ollama is disabled. Set OLLAMA_ENABLED=true in .env to use local free models.');
    }
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: [
          ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
          { role: 'user', content: prompt },
        ],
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
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed.message?.content) yield parsed.message.content;
        } catch {}
      }
    }
  }
}
