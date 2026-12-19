import { randomUUID } from "node:crypto";
import { FakeEmbeddingProvider } from "@tracepilot/ai";
import { eventSchema, type TraceEventInput } from "@tracepilot/shared";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Issue } from "../db/entities/issue.js";
import { Project } from "../db/entities/project.js";
import { User } from "../db/entities/user.js";
import { createAiQueue, embedScheduler } from "../queue/ai-queue.js";
import { createRedis } from "../queue/redis.js";
import { createTestDataSource, resetDatabase, testRedisUrl } from "../test/database.js";
import { createUser, silentLogger, TEST_QUEUE_PREFIX, testQueue } from "../test/helpers.js";
import { startAiWorker } from "../worker/ai-worker.js";
import { startEventsWorker } from "../worker/events-worker.js";
import { processEvent } from "../worker/process-event.js";
import { AI_LIMITS, reserveAiCall } from "./ai-limits.js";
import { embedIssue, type EmbedDeps } from "./embed-issue.js";
import { reembedIssues } from "./reembed.js";

let db: DataSource;
let embedder: FakeEmbeddingProvider;
let testerAiOn = true;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  embedder = new FakeEmbeddingProvider();
  testerAiOn = true;
});

const deps = (): EmbedDeps => ({ db, embedder, testerAiOn: () => Promise.resolve(testerAiOn) });

let slug = 0;
async function makeProject(kind: "owner" | "tester" | "demo", createdById: string | null = null) {
  slug += 1;
  return db.getRepository(Project).save({ name: `P${slug}`, slug: `p-${slug}`, kind, createdById });
}

async function makeTester(ai: { allowed: boolean; consent: boolean }) {
  const user = await createUser(db, {
    email: `t${randomUUID()}@example.com`,
    password: "long enough password",
    role: "tester",
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await db.getRepository(User).update(user.id, {
    aiAllowed: ai.allowed,
    aiConsentAt: ai.consent ? new Date() : null,
  });
  return user;
}

async function issueIn(projectId: string, overrides: Partial<TraceEventInput> = {}) {
  const event = eventSchema.parse({
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    type: "TypeError",
    message: "Cannot read properties of undefined (reading 'id') for om@example.com",
    stack: [{ file: "/app/src/cart.ts", function: "addItem", line: 4, inApp: true }],
    ...overrides,
  });
  const result = await processEvent(db, { projectId, receivedAt: new Date().toISOString(), event });
  return result.issueId;
}

async function stored(issueId: string) {
  const rows: { embedding: string | null; model: string | null }[] = await db.query(
    `SELECT embedding::text AS embedding, embedding_model AS model FROM issues WHERE id = $1`,
    [issueId],
  );
  return rows[0]!;
}

describe("embedIssue", () => {
  it("embeds an owner issue once, with redacted text, then skips it while unchanged", async () => {
    const project = await makeProject("owner");
    const issueId = await issueIn(project.id);

    expect(await embedIssue(deps(), issueId)).toBe("embedded");
    expect(await embedIssue(deps(), issueId)).toBe("unchanged");

    expect(embedder.calls).toHaveLength(1);
    expect(embedder.calls[0]).toContain("type: TypeError");
    expect(embedder.calls[0]).not.toContain("om@example.com");
    const row = await stored(issueId);
    expect(row.model).toBe("fake-embed-1");
    expect(row.embedding?.split(",")).toHaveLength(768);
  });

  it("embeds again when a resolution note changes the text, or the model changes", async () => {
    const project = await makeProject("owner");
    const issueId = await issueIn(project.id);
    await embedIssue(deps(), issueId);

    await db.getRepository(Issue).update(issueId, { resolutionNote: "Added a null check in cart" });
    expect(await embedIssue(deps(), issueId)).toBe("embedded");
    expect(embedder.calls[1]).toContain("resolution: Added a null check");

    await db.query(`UPDATE issues SET embedding_model = 'old-model' WHERE id = $1`, [issueId]);
    expect(await embedIssue(deps(), issueId)).toBe("embedded");
    expect(embedder.calls).toHaveLength(3);
  });

  it("never calls the provider for the demo or a tester without the switch, permission and consent", async () => {
    const demo = await makeProject("demo");
    const noPermission = await makeProject(
      "tester",
      (await makeTester({ allowed: false, consent: false })).id,
    );
    const noConsent = await makeProject(
      "tester",
      (await makeTester({ allowed: true, consent: false })).id,
    );
    const ready = await makeProject(
      "tester",
      (await makeTester({ allowed: true, consent: true })).id,
    );
    const orphan = await makeProject("tester", null);

    for (const project of [demo, noPermission, noConsent, orphan]) {
      expect(await embedIssue(deps(), await issueIn(project.id))).toBe("not_allowed");
    }
    testerAiOn = false;
    expect(await embedIssue(deps(), await issueIn(ready.id))).toBe("not_allowed");
    expect(embedder.calls).toHaveLength(0);

    testerAiOn = true;
    expect(await embedIssue(deps(), await issueIn(ready.id, { type: "RangeError" }))).toBe(
      "embedded",
    );
    expect(embedder.calls).toHaveLength(1);
  });

  it("stops at the daily cap without calling the provider", async () => {
    const tester = await makeTester({ allowed: true, consent: true });
    const project = await makeProject("tester", tester.id);
    for (let i = 0; i < AI_LIMITS.embed.perProject.tester; i += 1) {
      expect(await reserveAiCall(db.manager, "embed", project.id, "tester")).toBe(true);
    }
    expect(await embedIssue(deps(), await issueIn(project.id))).toBe("capped");
    expect(embedder.calls).toHaveLength(0);
  });

  it("does not count a project when the shared cap refuses the call", async () => {
    const project = await makeProject("owner");
    const limits = { perProject: { owner: 5, tester: 5, demo: 0 }, allTesters: 5, total: 1 };
    expect(await reserveAiCall(db.manager, "embed", project.id, "owner", limits)).toBe(true);
    expect(await reserveAiCall(db.manager, "embed", project.id, "owner", limits)).toBe(false);
    const rows: { count: number }[] = await db.query(
      `SELECT count FROM usage_counters WHERE scope = $1 AND kind = 'embed'`,
      [`project:${project.id}`],
    );
    expect(rows[0]?.count).toBe(1);
  });

  it("reports a missing issue", async () => {
    expect(await embedIssue(deps(), randomUUID())).toBe("missing");
  });
});

describe("reembedIssues", () => {
  it("embeds only issues without a vector from the current model, never the demo", async () => {
    const owner = await makeProject("owner");
    const demo = await makeProject("demo");
    const fresh = await issueIn(owner.id);
    const done = await issueIn(owner.id, { type: "RangeError" });
    await embedIssue(deps(), done);
    await issueIn(demo.id);
    embedder.calls.length = 0;

    const report = await reembedIssues(deps());
    expect(report).toMatchObject({ embedded: 1, not_allowed: 0 });
    expect(embedder.calls).toHaveLength(1);
    expect((await stored(fresh)).model).toBe("fake-embed-1");
  });
});

describe("embedding pipeline end to end", () => {
  const connection = createRedis(testRedisUrl(), { forWorker: true });
  const aiQueue = createAiQueue(connection, TEST_QUEUE_PREFIX);
  const workerEmbedder = new FakeEmbeddingProvider();
  const scheduleEmbed = embedScheduler(aiQueue);
  afterAll(async () => {
    await aiQueue.close();
    await connection.quit();
  });

  it("embeds each new issue after the events worker stores it", async () => {
    await aiQueue.obliterate({ force: true });
    await testQueue().queue.obliterate({ force: true });
    const events = startEventsWorker({
      db,
      connection,
      logger: silentLogger,
      prefix: TEST_QUEUE_PREFIX,
      scheduleEmbed,
    });
    const ai = startAiWorker({
      db,
      connection,
      logger: silentLogger,
      embedder: workerEmbedder,
      testerAiOn: () => Promise.resolve(false),
      prefix: TEST_QUEUE_PREFIX,
    });
    try {
      const project = await makeProject("owner");
      const make = (type: string) =>
        eventSchema.parse({
          eventId: randomUUID(),
          timestamp: new Date().toISOString(),
          type,
          message: "boom",
          stack: [],
        });
      const receivedAt = new Date().toISOString();
      await testQueue().queue.addBulk(
        [make("TypeError"), make("TypeError"), make("RangeError")].map((event) => ({
          name: "event" as const,
          data: { projectId: project.id, receivedAt, event },
        })),
      );

      const until = Date.now() + 10_000;
      let embedded = 0;
      while (Date.now() < until) {
        const rows: { n: number }[] = await db.query(
          `SELECT count(*)::int AS n FROM issues WHERE project_id = $1 AND embedding IS NOT NULL`,
          [project.id],
        );
        embedded = rows[0]?.n ?? 0;
        if (embedded === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(embedded).toBe(2);
      expect(workerEmbedder.calls).toHaveLength(2);
    } finally {
      await events.close();
      await ai.close();
    }
  });
});
