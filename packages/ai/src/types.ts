import type { ZodType } from "zod";

export const EMBEDDING_DIMENSIONS = 768;

export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}

export interface GenerateRequest<T> {
  system: string;
  prompt: string;
  schema: ZodType<T>;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generate<T>(request: GenerateRequest<T>): Promise<T>;
}

export type AiErrorKind = "quota" | "unavailable" | "invalid_response" | "config";

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}
