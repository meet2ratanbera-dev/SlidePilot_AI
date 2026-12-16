import { GeminiProvider } from './gemini-provider.js';
import { GroqProvider } from './groq-provider.js';
import { OpenRouterProvider } from './openrouter-provider.js';
import { OllamaProvider } from './ollama-provider.js';

export function createProviderRegistry(config) {
  const providers = {
    gemini: new GeminiProvider(config.gemini),
    openrouter: new OpenRouterProvider(config.openrouter),
    ollama: new OllamaProvider(config.ollama),
    groq: new GroqProvider(config.groq),
  };

  function getProvider(preferredId = config.aiProvider) {
    const requested = providers[preferredId];
    if (requested?.isConfigured()) return requested;
    const configuredFallback = Object.values(providers).find(p => p.isConfigured());
    return configuredFallback || requested || providers.gemini;
  }

  function getStatus() {
    const active = getProvider();
    return {
      activeProvider: active.id,
      activeModel: active.model,
      configured: active.isConfigured(),
      providers: Object.values(providers).map(p => ({
        id: p.id,
        name: p.name,
        model: p.model,
        configured: p.isConfigured(),
      })),
    };
  }

  return { getProvider, getStatus };
}
