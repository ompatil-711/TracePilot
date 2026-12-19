import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FakeEmbeddingProvider, FakeLlmProvider } from "./fake.js";
import { AiError, EMBEDDING_DIMENSIONS } from "./types.js";
import { cosineSimilarity } from "./vector.js";

describe("FakeEmbeddingProvider", () => {
  it("gives the same unit vector for the same text and records calls", async () => {
    const fake = new FakeEmbeddingProvider();
    const a = await fake.embed("TypeError cannot read id of undefined");
    const b = await fake.embed("TypeError cannot read id of undefined");
    expect(a).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(a).toEqual(b);
    expect(Math.hypot(...a)).toBeCloseTo(1, 6);
    expect(fake.calls).toHaveLength(2);
  });

  it("puts similar texts closer than unrelated ones", async () => {
    const fake = new FakeEmbeddingProvider();
    const base = await fake.embed(
      "TypeError cannot read properties of undefined reading id in cart",
    );
    const near = await fake.embed(
      "TypeError cannot read properties of undefined reading id in checkout",
    );
    const far = await fake.embed("ECONNREFUSED redis connection lost on port 6379");
    expect(cosineSimilarity(base, near)).toBeGreaterThan(cosineSimilarity(base, far));
  });
});

describe("FakeLlmProvider", () => {
  const schema = z.object({ summary: z.string() });

  it("returns the responder's reply when it matches the schema", async () => {
    const fake = new FakeLlmProvider(() => ({ summary: "ok" }));
    await expect(fake.generate({ system: "s", prompt: "p", schema })).resolves.toEqual({
      summary: "ok",
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("rejects a reply that does not match the schema", async () => {
    const fake = new FakeLlmProvider(() => ({ summary: 5 }));
    await expect(fake.generate({ system: "s", prompt: "p", schema })).rejects.toMatchObject({
      kind: "invalid_response",
    });
    await expect(fake.generate({ system: "s", prompt: "p", schema })).rejects.toBeInstanceOf(
      AiError,
    );
  });
});
