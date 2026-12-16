import { BaseAIProvider } from './base-provider.js';

export class GroqProvider extends BaseAIProvider {
  constructor({ apiKey, model = 'llama-3.3-70b-versatile' } = {}) {
    super({ id: 'groq', name: 'Groq', model });
    this.apiKey = apiKey || '';
  }

  isConfigured() {
    return Boolean(this.apiKey);
  }

  async generateText({ prompt, systemInstruction }) {
    if (!this.isConfigured()) {
      throw new Error('GROQ_API_KEY is not configured on the server.');
    }
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Groq API returned HTTP ${res.status}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }
}
