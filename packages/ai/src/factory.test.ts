import { describe, expect, it } from "vitest";
import { createProviders } from "./factory.js";
import { FakeEmbeddingProvider } from "./fake.js";
import { GeminiEmbeddingProvider, GeminiLlmProvider } from "./gemini.js";
import { AiError } from "./types.js";

const models = { embedModel: "embed-model", llmModel: "llm-model" };

describe("createProviders", () => {
  it("returns nothing when AI is off", () => {
    expect(createProviders({ provider: "off", ...models })).toBeNull();
  });

  it("returns fakes for tests", () => {
    expect(createProviders({ provider: "fake", ...models })?.embedder).toBeInstanceOf(
      FakeEmbeddingProvider,
    );
  });

  it("returns Gemini providers with the configured models", () => {
    const providers = createProviders({ provider: "gemini", ...models, geminiApiKey: "k" });
    expect(providers?.embedder).toBeInstanceOf(GeminiEmbeddingProvider);
    expect(providers?.llm).toBeInstanceOf(GeminiLlmProvider);
    expect(providers?.embedder.model).toBe("embed-model");
    expect(providers?.llm.model).toBe("llm-model");
  });

  it("refuses Gemini without a key", () => {
    expect(() => createProviders({ provider: "gemini", ...models })).toThrow(AiError);
  });
});
