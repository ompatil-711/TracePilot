import { describe, expect, it } from "vitest";
import { z } from "zod";
import { GEMINI_BASE_URL, GeminiEmbeddingProvider, GeminiLlmProvider } from "./gemini.js";
import { AiError } from "./types.js";

const KEY = "test-key-not-real";

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: input instanceof Request ? input.url : input.toString(), init: init ?? {} });
    return respond();
  }) as typeof globalThis.fetch;
  return { calls, fetch };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const values = Array.from({ length: 768 }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0));

describe("GeminiEmbeddingProvider", () => {
  it("calls embedContent with the key in a header and returns a unit vector", async () => {
    const { calls, fetch } = fakeFetch(() => json({ embedding: { values } }));
    const embedder = new GeminiEmbeddingProvider({ apiKey: KEY, model: "embed-model", fetch });
    const vector = await embedder.embed("TypeError: x");

    expect(vector[0]).toBeCloseTo(0.6);
    expect(vector[1]).toBeCloseTo(0.8);
    const call = calls[0]!;
    expect(call.url).toBe(`${GEMINI_BASE_URL}/models/embed-model:embedContent`);
    expect(call.url).not.toContain(KEY);
    expect((call.init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect(JSON.parse(call.init.body as string)).toMatchObject({
      content: { parts: [{ text: "TypeError: x" }] },
      outputDimensionality: 768,
    });
  });

  it("rejects an embedding of the wrong size", async () => {
    const { fetch } = fakeFetch(() => json({ embedding: { values: [1, 2, 3] } }));
    const embedder = new GeminiEmbeddingProvider({ apiKey: KEY, model: "m", fetch });
    await expect(embedder.embed("x")).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it.each([
    [429, "quota"],
    [403, "config"],
    [404, "config"],
    [503, "unavailable"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const { fetch } = fakeFetch(() => json({ error: {} }, status));
    const embedder = new GeminiEmbeddingProvider({ apiKey: KEY, model: "m", fetch });
    await expect(embedder.embed("x")).rejects.toMatchObject({ kind });
  });

  it("maps a network failure to unavailable without leaking the key", async () => {
    const { fetch } = fakeFetch(() => Promise.reject(new Error(`boom ${KEY}`)));
    const embedder = new GeminiEmbeddingProvider({ apiKey: KEY, model: "m", fetch });
    const error = await embedder.embed("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect((error as AiError).kind).toBe("unavailable");
    expect((error as AiError).message).not.toContain(KEY);
  });

  it("says when Gemini did not answer in time", async () => {
    const fetch = () => Promise.reject(new DOMException("The operation timed out", "TimeoutError"));
    const embedder = new GeminiEmbeddingProvider({ apiKey: KEY, model: "m", fetch });
    await expect(embedder.embed("x")).rejects.toMatchObject({
      kind: "unavailable",
      message: "Gemini did not answer in time",
    });
  });

  it("refuses to start without a key", () => {
    expect(() => new GeminiEmbeddingProvider({ apiKey: "", model: "m" })).toThrow(AiError);
  });
});

describe("GeminiLlmProvider", () => {
  const schema = z.object({ summary: z.string(), citations: z.array(z.string()) });
  const reply = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });

  it("asks for JSON and validates the reply with the schema", async () => {
    const { calls, fetch } = fakeFetch(() => reply('{"summary":"null id","citations":["a"]}'));
    const llm = new GeminiLlmProvider({ apiKey: KEY, model: "llm-model", fetch });
    await expect(llm.generate({ system: "sys", prompt: "user", schema })).resolves.toEqual({
      summary: "null id",
      citations: ["a"],
    });
    const body = JSON.parse(calls[0]!.init.body as string) as Record<string, unknown>;
    expect(calls[0]!.url).toBe(`${GEMINI_BASE_URL}/models/llm-model:generateContent`);
    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: "sys" }] },
      contents: [{ role: "user", parts: [{ text: "user" }] }],
      generationConfig: { responseMimeType: "application/json" },
    });
    expect(Object.keys(body).sort()).toEqual(["contents", "generationConfig", "systemInstruction"]);
  });

  it.each([
    ["text that is not JSON", reply("not json")],
    ["JSON of the wrong shape", reply('{"summary":1}')],
    ["no candidates", json({ candidates: [] })],
  ])("rejects %s", async (_name, response) => {
    const { fetch } = fakeFetch(() => response);
    const llm = new GeminiLlmProvider({ apiKey: KEY, model: "m", fetch });
    await expect(llm.generate({ system: "s", prompt: "p", schema })).rejects.toMatchObject({
      kind: "invalid_response",
    });
  });
});
