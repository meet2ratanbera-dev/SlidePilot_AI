import { GoogleGenAI } from '@google/genai';
import { BaseAIProvider } from './base-provider.js';

export class GeminiProvider extends BaseAIProvider {
  constructor({ apiKey, model = 'gemini-2.5-flash' } = {}) {
    super({ id: 'gemini', name: 'Google Gemini (Free Tier)', model, supportsVision: true });
    this.apiKey = apiKey || '';
    this.client = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  isConfigured() {
    return Boolean(this.apiKey && this.client);
  }

  buildInput({ prompt, imageBase64, imageMimeType }) {
    if (imageBase64 && imageMimeType) {
      return [
        { type: 'text', text: prompt },
        { type: 'image', data: imageBase64, mime_type: imageMimeType },
      ];
    }
    return prompt;
  }

  async generateText({ prompt, systemInstruction, imageBase64, imageMimeType }) {
    if (!this.isConfigured()) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    const interaction = await this.client.interactions.create({
      model: this.model,
      input: this.buildInput({ prompt, imageBase64, imageMimeType }),
      system_instruction: systemInstruction || undefined,
      store: false,
    });
    return interaction.output_text || '';
  }

  async *streamText({ prompt, systemInstruction, imageBase64, imageMimeType }) {
    if (!this.isConfigured()) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    const stream = await this.client.interactions.create({
      model: this.model,
      input: this.buildInput({ prompt, imageBase64, imageMimeType }),
      system_instruction: systemInstruction || undefined,
      stream: true,
      store: false,
    });
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
        yield event.delta.text;
      }
    }
  }
}
