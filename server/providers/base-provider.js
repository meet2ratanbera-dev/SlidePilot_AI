export class BaseAIProvider {
  constructor({ id, name, model }) {
    this.id = id;
    this.name = name;
    this.model = model;
  }

  isConfigured() {
    return false;
  }

  async generateText() {
    throw new Error(`${this.name} provider is not implemented.`);
  }

  async *streamText() {
    const text = await this.generateText(...arguments);
    if (text) yield text;
  }
}
