import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FakeEmbeddingProvider, FakeLlmProvider } from "@tracepilot/ai";
import request from "supertest";
import { TracePilotClient } from "tracepilot-node";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiExplanation } from "../db/entities/ai-explanation.js";
import { Issue } from "../db/entities/issue.js";
import type { ExplainState } from "../ai/explain-issue.js";
import type { SimilarResult } from "../ai/similar-issues.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { cookieFrom, testApp } from "../test/helpers.js";
import {
  applyDemoAi,
  DEMO_AI_FILE,
  demoIssueIds,
  generateDemoAi,
  readDemoAi,
  type DemoAiFile,
} from "./demo-ai.js";
import { ensureDemoProject } from "./demo-project.js";
import { resetDemo, SEED_PLAN } from "./demo-reset.js";

const SLOW = { timeout: 60_000 };
let db: DataSource;
let projectId: string;
let file: DemoAiFile;
let embedder: FakeEmbeddingProvider;
let llm: FakeLlmProvider;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  await resetDatabase(db);
  projectId = (await ensureDemoProject(db)).id;
  await resetDemo(db, projectId);
  embedder = new FakeEmbeddingProvider();
  llm = new FakeLlmProvider((req) => ({
    summary: "Saved explanation.",
    likelyCause: "A made-up cause.",
    suggestedFixes: ["A made-up fix."],
    confidence: "medium",
    citations: req.prompt.includes('"ref": "E1"') ? [{ ref: "E1", why: "Looks the same." }] : [],
  }));
  file = await generateDemoAi({ db, embedder, llm }, projectId);
}, 60_000);

afterAll(async () => {
  await db.destroy();
});

describe("demo AI results", SLOW, () => {
  it("finds every seeded demo issue by its seed source", async () => {
    const ids = await demoIssueIds(db, projectId);
    expect([...ids.keys()].sort()).toEqual(SEED_PLAN.map((plan) => plan.source).sort());
  });

  it("generates one embedding and one explanation per demo issue", () => {
    expect(Object.keys(file.issues).sort()).toEqual(SEED_PLAN.map((plan) => plan.source).sort());
    expect(embedder.calls).toHaveLength(SEED_PLAN.length);
    expect(llm.calls).toHaveLength(SEED_PLAN.length);
    expect(file).toMatchObject({ version: 1, embedModel: "fake-embed-1", llmModel: "fake-llm-1" });
    const cited = Object.values(file.issues).flatMap((entry) => entry.explanation.citations);
    expect(cited.length).toBeGreaterThan(0);
    for (const citation of cited) expect(Object.keys(file.issues)).toContain(citation.source);
  });

  it("survives a nightly reset: new issue ids get the saved vectors and answers, once", async () => {
    const before = new Set((await db.getRepository(Issue).findBy({ projectId })).map((i) => i.id));
    await resetDemo(db, projectId);
    const issues = await db.getRepository(Issue).findBy({ projectId });
    expect(issues.some((issue) => before.has(issue.id))).toBe(false);

    const callsBefore = llm.calls.length + embedder.calls.length;
    const first = await applyDemoAi(db, projectId, file);
    const second = await applyDemoAi(db, projectId, file);
    expect(first).toEqual({ vectors: SEED_PLAN.length, explanations: SEED_PLAN.length });
    expect(second).toEqual({ vectors: SEED_PLAN.length, explanations: 0 });
    expect(llm.calls.length + embedder.calls.length).toBe(callsBefore);

    const rows = await db.getRepository(AiExplanation).findBy({ projectId });
    expect(rows).toHaveLength(SEED_PLAN.length);
    const current = new Set(issues.map((issue) => issue.id));
    for (const row of rows) {
      expect(row.pregenerated).toBe(true);
      for (const id of row.evidenceIssueIds) expect(current.has(id)).toBe(true);
    }
    const embedded: { n: number }[] = await db.query(
      `SELECT count(*)::int AS n FROM issues WHERE project_id = $1 AND embedding IS NOT NULL`,
      [projectId],
    );
    expect(embedded[0]?.n).toBe(SEED_PLAN.length);
  });

  it("serves saved results on the demo routes without any AI provider", async () => {
    await resetDemo(db, projectId);
    await applyDemoAi(db, projectId, file);
    const runtime = {
      projectId,
      client: new TracePilotClient({ apiKey: "unused", endpoint: "http://127.0.0.1:9" }),
    };
    const app = testApp(db, { demo: { enabled: true, runtime: () => runtime } });
    const session = await request(app).post("/v1/demo/session");
    const cookie = cookieFrom(session, "tp_demo")?.pair ?? "";
    const target = await db.getRepository(Issue).findOneByOrFail({ projectId, status: "open" });

    const explain = await request(app)
      .get(`/v1/demo/issues/${target.id}/explain`)
      .set("Cookie", cookie);
    expect(explain.status).toBe(200);
    const state = explain.body as ExplainState;
    expect(state.availability).toBe("demo");
    expect(state.explanation).toMatchObject({ pregenerated: true, model: "fake-llm-1" });

    const similar = await request(app)
      .get(`/v1/demo/issues/${target.id}/similar`)
      .set("Cookie", cookie);
    expect(similar.status).toBe(200);
    expect((similar.body as SimilarResult).embedded).toBe(true);

    expect(
      (await request(app).post(`/v1/demo/issues/${target.id}/explain`).set("Cookie", cookie))
        .status,
    ).toBe(404);
    expect((await request(app).get(`/v1/demo/issues/${target.id}/explain`)).status).toBe(401);
    await runtime.client.close(0);
  });
});

describe("demo AI file", () => {
  it("is optional, and a broken file is refused", async () => {
    const dir = await mkdtemp(join(tmpdir(), "demo-ai-"));
    expect(await readDemoAi(pathToFileURL(join(dir, "missing.json")))).toBeNull();
    const bad = join(dir, "bad.json");
    await writeFile(bad, JSON.stringify({ version: 1, issues: { x: { embedding: [1] } } }));
    await expect(readDemoAi(pathToFileURL(bad))).rejects.toThrow();
  });

  it("when committed, is valid and covers every seeded demo issue", async () => {
    const committed = await readDemoAi(DEMO_AI_FILE);
    if (!committed) return;
    expect(Object.keys(committed.issues).sort()).toEqual(
      SEED_PLAN.map((plan) => plan.source).sort(),
    );
  });
});
