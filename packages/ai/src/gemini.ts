import { z } from "zod";
import { AiError, EMBEDDING_DIMENSIONS } from "./types.js";
import type { EmbeddingProvider, GenerateRequest, LlmProvider } from "./types.js";
import { normalise } from "./vector.js";

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const MAX_EMBED_CHARS = 8000;
export const LLM_TIMEOUT_MS = 60_000;

export interface GeminiOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

const embedResponse = z.object({ embedding: z.object({ values: z.array(z.number()) }) });

const generateResponse = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
});

class GeminiClient {
  private readonly fetch: typeof globalThis.fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: GeminiOptions) {
    if (!options.apiKey) throw new AiError("config", "GEMINI_API_KEY is not set");
    this.fetch = options.fetch ?? globalThis.fetch;
    this.baseUrl = (options.baseUrl ?? GEMINI_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  async post(method: string, body: unknown): Promise<unknown> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.options.model)}:${method}`;
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.options.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new AiError(
        "unavailable",
        timedOut ? "Gemini did not answer in time" : "Gemini could not be reached",
      );
    }
    if (response.status === 429) throw new AiError("quota", "Gemini quota is used up");
    if ([400, 401, 403, 404].includes(response.status)) {
      throw new AiError("config", `Gemini refused the request (${response.status})`);
    }
    if (!response.ok) throw new AiError("unavailable", `Gemini returned ${response.status}`);
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new AiError("invalid_response", "Gemini sent a reply that is not JSON");
    }
  }
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly name = "gemini";
  readonly model: string;
  readonly dimensions = EMBEDDING_DIMENSIONS;
  private readonly client: GeminiClient;

  constructor(options: GeminiOptions) {
    this.client = new GeminiClient(options);
    this.model = options.model;
  }

  async embed(text: string): Promise<number[]> {
    const reply = embedResponse.safeParse(
      await this.client.post("embedContent", {
        content: { parts: [{ text: text.slice(0, MAX_EMBED_CHARS) }] },
        taskType: "SEMANTIC_SIMILARITY",
        outputDimensionality: this.dimensions,
      }),
    );
    if (!reply.success || reply.data.embedding.values.length !== this.dimensions) {
      throw new AiError("invalid_response", "Gemini sent an embedding of the wrong shape");
    }
    return normalise(reply.data.embedding.values);
  }
}

export class GeminiLlmProvider implements LlmProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly client: GeminiClient;

  constructor(options: GeminiOptions) {
    this.client = new GeminiClient({ timeoutMs: LLM_TIMEOUT_MS, ...options });
    this.model = options.model;
  }

  async generate<T>(request: GenerateRequest<T>): Promise<T> {
    const reply = generateResponse.safeParse(
      await this.client.post("generateContent", {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    );
    const text = reply.success
      ? reply.data.candidates?.[0]?.content?.parts.map((part) => part.text ?? "").join("")
      : undefined;
    if (!text) throw new AiError("invalid_response", "Gemini sent no text");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiError("invalid_response", "Gemini text is not JSON");
    }
    const parsed = request.schema.safeParse(json);
    if (!parsed.success)
      throw new AiError("invalid_response", "Gemini reply did not match the schema");
    return parsed.data;
  }
}
