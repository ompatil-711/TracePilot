import { createHash } from "node:crypto";
import { AiError, EMBEDDING_DIMENSIONS } from "./types.js";
import type { EmbeddingProvider, GenerateRequest, LlmProvider } from "./types.js";
import { normalise } from "./vector.js";

function bucket(word: string, dimensions: number): { index: number; sign: number } {
  const digest = createHash("sha256").update(word).digest();
  return { index: digest.readUInt32BE(0) % dimensions, sign: (digest[4] ?? 0) % 2 === 0 ? 1 : -1 };
}

export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly name = "fake";
  readonly model = "fake-embed-1";
  readonly calls: string[] = [];

  constructor(readonly dimensions = EMBEDDING_DIMENSIONS) {}

  embed(text: string): Promise<number[]> {
    this.calls.push(text);
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      const { index, sign } = bucket(word, this.dimensions);
      vector[index] = (vector[index] ?? 0) + sign;
    }
    return Promise.resolve(normalise(vector));
  }
}

export type FakeResponder = (request: GenerateRequest<unknown>) => unknown;

export class FakeLlmProvider implements LlmProvider {
  readonly name = "fake";
  readonly model = "fake-llm-1";
  readonly calls: GenerateRequest<unknown>[] = [];

  constructor(private readonly responder: FakeResponder = () => ({})) {}

  generate<T>(request: GenerateRequest<T>): Promise<T> {
    this.calls.push(request);
    const parsed = request.schema.safeParse(this.responder(request));
    if (!parsed.success) {
      return Promise.reject(
        new AiError("invalid_response", "The model reply did not match the schema"),
      );
    }
    return Promise.resolve(parsed.data);
  }
}
