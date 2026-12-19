import { FakeEmbeddingProvider, FakeLlmProvider } from "./fake.js";
import { GeminiEmbeddingProvider, GeminiLlmProvider } from "./gemini.js";
import { AiError } from "./types.js";
import type { EmbeddingProvider, LlmProvider } from "./types.js";

export const AI_PROVIDERS = ["off", "fake", "gemini"] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

export interface AiConfig {
  provider: AiProviderName;
  embedModel: string;
  llmModel: string;
  geminiApiKey?: string | undefined;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface AiProviders {
  embedder: EmbeddingProvider;
  llm: LlmProvider;
}

export function createProviders(config: AiConfig): AiProviders | null {
  switch (config.provider) {
    case "off":
      return null;
    case "fake":
      return { embedder: new FakeEmbeddingProvider(), llm: new FakeLlmProvider() };
    case "gemini": {
      if (!config.geminiApiKey)
        throw new AiError("config", "AI_PROVIDER=gemini needs GEMINI_API_KEY");
      const shared = {
        apiKey: config.geminiApiKey,
        ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
        ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
      };
      return {
        embedder: new GeminiEmbeddingProvider({ ...shared, model: config.embedModel }),
        llm: new GeminiLlmProvider({ ...shared, model: config.llmModel }),
      };
    }
  }
}
