import { GeminiProvider } from './gemini-provider.js';
import { GroqProvider } from './groq-provider.js';
import { OpenRouterProvider } from './openrouter-provider.js';
import { OllamaProvider } from './ollama-provider.js';

export const DEFAULT_PROVIDER_PRIORITY = ['ollama', 'gemini', 'groq', 'openrouter'];

export function createProviderRegistry(config = {}) {
  const providers = {
    ollama: new OllamaProvider(config.ollama),
    gemini: new GeminiProvider(config.gemini),
    groq: new GroqProvider(config.groq),
    openrouter: new OpenRouterProvider(config.openrouter),
  };

  const defaultPriority = Array.isArray(config.aiPriority) && config.aiPriority.length
    ? config.aiPriority
    : DEFAULT_PROVIDER_PRIORITY;

  function buildOrder(preferredId = config.aiProvider, customPriority = null, requireVision = false) {
    const baseOrder = [
      ...(preferredId ? [preferredId] : []),
      ...(Array.isArray(customPriority) && customPriority.length ? customPriority : defaultPriority),
      ...DEFAULT_PROVIDER_PRIORITY,
    ];
    const seen = new Set();
    const list = [];
    for (const id of baseOrder) {
      const clean = String(id || '').trim().toLowerCase();
      if (!clean || seen.has(clean) || !providers[clean]) continue;
      seen.add(clean);
      list.push(providers[clean]);
    }
    if (requireVision) {
      const visionFirst = list.filter(p => p.supportsVision);
      const rest = list.filter(p => !p.supportsVision);
      return [...visionFirst, ...rest];
    }
    return list;
  }

  function getConfiguredChain(preferredId, customPriority, requireVision = false) {
    return buildOrder(preferredId, customPriority, requireVision).filter(p => p.isConfigured());
  }

  function getProvider(preferredId = config.aiProvider, customPriority = null) {
    const chain = getConfiguredChain(preferredId, customPriority, false);
    if (chain.length) return chain[0];
    return providers[preferredId] || providers[defaultPriority[0]] || providers.ollama;
  }

  async function runWithFallback({
    preferredId,
    providerPriority,
    requireVision = false,
    task,
  }) {
    const chain = getConfiguredChain(preferredId, providerPriority, requireVision);
    if (!chain.length) {
      const err = new Error('No free AI provider is configured. Enable Ollama locally or add a free Gemini/Groq/OpenRouter key.');
      err.code = 'AI_NOT_CONFIGURED';
      err.statusCode = 503;
      throw err;
    }

    const errors = [];
    for (let i = 0; i < chain.length; i++) {
      const provider = chain[i];
      try {
        const result = await task(provider, { usedFallback: i > 0, previousErrors: [...errors] });
        return {
          result,
          provider,
          usedFallback: i > 0,
          visionUsed: Boolean(requireVision && provider.supportsVision),
        };
      } catch (err) {
        errors.push({ provider: provider.id, message: err?.message || 'Provider failed' });
      }
    }

    const finalErr = new Error(
      `All configured AI providers failed (${errors.map(e => `${e.provider}: ${e.message}`).join('; ')}).`
    );
    finalErr.code = 'AI_PROVIDERS_UNAVAILABLE';
    finalErr.statusCode = 502;
    throw finalErr;
  }

  function getStatus() {
    const active = getProvider();
    return {
      activeProvider: active.id,
      activeModel: active.model,
      supportsVision: Boolean(active.supportsVision),
      configured: active.isConfigured(),
      priority: defaultPriority,
      providers: buildOrder(undefined, defaultPriority, false).map(p => ({
        id: p.id,
        name: p.name,
        model: p.model,
        supportsVision: Boolean(p.supportsVision),
        configured: p.isConfigured(),
      })),
    };
  }

  return { getProvider, getConfiguredChain, runWithFallback, getStatus };
}
