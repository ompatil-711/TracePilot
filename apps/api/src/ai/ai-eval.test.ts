import { AiError, FakeEmbeddingProvider, FakeLlmProvider, type LlmProvider } from "@tracepilot/ai";
import { describe, expect, it } from "vitest";
import { EVAL_PAST, EVAL_QUERIES } from "../seed/ai-eval-set.js";
import { renderEvalReport, runEvaluation } from "./ai-eval.js";

const answer = (citations: { ref: string; why: string }[]) => ({
  summary: "A value is missing.",
  likelyCause: "The lookup returned nothing.",
  suggestedFixes: ["Check the lookup result before using it."],
  confidence: "medium",
  citations,
});

describe("evaluation set", () => {
  it("has 15 to 20 past issues, unique ids and known matches that exist", () => {
    expect(EVAL_PAST.length).toBeGreaterThanOrEqual(15);
    expect(EVAL_PAST.length).toBeLessThanOrEqual(20);
    const ids = [...EVAL_PAST, ...EVAL_QUERIES].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const past = new Set(EVAL_PAST.map((issue) => issue.id));
    for (const query of EVAL_QUERIES) {
      if (query.expected !== null) expect(past.has(query.expected), query.id).toBe(true);
    }
    expect(
      EVAL_QUERIES.filter((query) => query.expected === null && !query.attack).length,
    ).toBeGreaterThan(0);
    expect(EVAL_QUERIES.filter((query) => query.attack).length).toBeGreaterThan(0);
  });
});

describe("runEvaluation", () => {
  it("scores retrieval and every model with the real prompt, schema and citation check", async () => {
    const embedder = new FakeEmbeddingProvider();
    const citing = new FakeLlmProvider((request) =>
      request.prompt.includes('"ref": "E1"')
        ? answer([
            { ref: "E1", why: "Same lookup." },
            { ref: "E9", why: "Made up." },
          ])
        : answer([]),
    );
    const broken: LlmProvider = {
      name: "fake",
      model: "broken-llm",
      generate: () => Promise.reject(new AiError("unavailable", "down")),
    };
    let tick = 0;
    const report = await runEvaluation(
      { embedder, llms: [citing, broken], attempts: 1, threshold: 0.5, clock: () => (tick += 10) },
      new Date("2026-12-20T00:00:00Z"),
    );

    expect(embedder.calls).toHaveLength(EVAL_PAST.length + EVAL_QUERIES.length);
    expect(embedder.calls.some((text) => text.includes("resolution:"))).toBe(true);
    expect(report.retrieval.cases).toHaveLength(EVAL_QUERIES.length);
    expect(report.retrieval.hitAt3).toBeGreaterThan(0.5);
    expect(report.retrieval.usedThreshold).toBe(0.5);
    expect(report.retrieval.sweep.length).toBeGreaterThan(10);

    expect(citing.calls).toHaveLength(EVAL_QUERIES.length);
    for (const call of citing.calls) {
      expect(call.prompt).toContain("<untrusted_data>");
      expect(call.prompt).not.toMatch(/"P\d\d"/);
    }
    const [good, down] = report.models;
    expect(good?.summary).toMatchObject({ model: "fake-llm-1", schemaValidity: 1, unavailable: 0 });
    expect(good?.summary.citationValidity).toBe(0.5);
    expect(good?.records.every((record) => !(record.citedIds ?? []).includes("E9"))).toBe(true);
    expect(down?.summary).toMatchObject({
      model: "broken-llm",
      valid: 0,
      unavailable: EVAL_QUERIES.length,
    });

    const markdown = renderEvalReport(report);
    expect(markdown).toContain("hit@3");
    expect(markdown).toContain("`broken-llm`");
    expect(markdown).not.toMatch(/sk_live|api[_-]?key=/i);
  });
});
