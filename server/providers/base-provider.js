export class BaseAIProvider {
  constructor({ id, name, model, supportsVision = false }) {
    this.id = id;
    this.name = name;
    this.model = model;
    this.supportsVision = Boolean(supportsVision);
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
