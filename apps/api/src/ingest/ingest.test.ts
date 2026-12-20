import { randomUUID } from "node:crypto";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiKey } from "../db/entities/api-key.js";
import { Project, type ProjectKind } from "../db/entities/project.js";
import { generateApiKey } from "../keys/api-key-format.js";
import { jobIdFor } from "../queue/events-queue.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, testApp, testQueue } from "../test/helpers.js";
import { utcDay } from "./counters.js";

let db: DataSource;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  await testQueue().queue.obliterate({ force: true });
});

async function projectWithKey(kind: ProjectKind = "owner", testerExpiresAt?: Date) {
  const creator =
    kind === "tester"
      ? await createUser(db, {
          email: `t-${randomUUID().slice(0, 8)}@example.com`,
          password: "a-long-enough-password",
          role: "tester",
          expiresAt: testerExpiresAt ?? new Date(Date.now() + 86_400_000),
        })
      : null;
  const project = await db.getRepository(Project).save({
    name: `P ${kind}`,
    slug: `p-${randomUUID().slice(0, 8)}`,
    kind,
    createdById: creator?.id ?? null,
  });
  const key = generateApiKey();
  await db.getRepository(ApiKey).save({
    projectId: project.id,
    name: "test",
    prefix: key.prefix,
    keyHash: key.hash,
    lastUsedAt: null,
    revokedAt: null,
  });
  return { project, key: key.key };
}

function event(overrides: Record<string, unknown> = {}) {
  return {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    type: "TypeError",
    message: "Cannot read properties of undefined (reading 'id')",
    stack: [{ file: "/app/src/chat/socket.ts", function: "onMessage", line: 42, inApp: true }],
    ...overrides,
  };
}

const send = (key: string | undefined, body: unknown, target = app) => {
  const call = request(target).post("/v1/ingest");
  return (key ? call.set("X-Api-Key", key) : call).send(body as object);
};

async function setCounter(scope: string, count: number) {
  await db.query(
    "INSERT INTO usage_counters (scope, kind, day, count) VALUES ($1, 'events', $2, $3)",
    [scope, utcDay(), count],
  );
}

async function counter(scope: string): Promise<number> {
  const rows = await db.query<{ count: number }[]>(
    "SELECT count FROM usage_counters WHERE scope = $1 AND day = $2",
    [scope, utcDay()],
  );
  return rows[0]?.count ?? 0;
}

describe("POST /v1/ingest", () => {
  it("needs a valid API key", async () => {
    expect((await send(undefined, { events: [event()] })).status).toBe(401);
    expect((await send("tp_live_nope", { events: [event()] })).status).toBe(401);
  });

  it("accepts a batch, queues one job per event with a stable id, and counts it", async () => {
    const { project, key } = await projectWithKey();
    const events = [event(), event()];
    const res = await send(key, { events });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: 2 });

    const { queue } = testQueue();
    for (const e of events) {
      const job = await queue.getJob(jobIdFor(project.id, e.eventId));
      expect(job?.data.projectId).toBe(project.id);
      expect(job?.data.event.eventId).toBe(e.eventId);
    }
    expect(await counter(`project:${project.id}`)).toBe(2);
  });

  it("redacts before the event reaches the queue", async () => {
    const { project, key } = await projectWithKey();
    const e = event({
      message: "No user om@example.com",
      context: { headers: { authorization: "Bearer abcdefghijkl" }, route: "/login" },
    });
    await send(key, { events: [e] });
    const job = await testQueue().queue.getJob(jobIdFor(project.id, e.eventId));
    const stored = JSON.stringify(job?.data);
    expect(stored).not.toContain("om@example.com");
    expect(stored).not.toContain("abcdefghijkl");
    expect(job?.data.event.message).toBe("No user [REDACTED]");
  });

  it("treats the same event id twice in a batch as one", async () => {
    const { key } = await projectWithKey();
    const e = event();
    const res = await send(key, { events: [e, e] });
    expect(res.body).toEqual({ accepted: 1 });
  });

  it("does not create a second job when the same event is resent", async () => {
    const { key } = await projectWithKey();
    const e = event();
    await send(key, { events: [e] });
    await send(key, { events: [e] });
    expect(await testQueue().queue.getWaitingCount()).toBe(1);
  });

  it("clips very long messages instead of refusing them", async () => {
    const { project, key } = await projectWithKey();
    const e = event({ message: "x".repeat(20_000) });
    expect((await send(key, { events: [e] })).status).toBe(202);
    const job = await testQueue().queue.getJob(jobIdFor(project.id, e.eventId));
    expect(job?.data.event.message).toHaveLength(8192);
  });

  it.each([
    ["no events", { events: [] }],
    ["too many events", { events: Array.from({ length: 51 }, () => event()) }],
    ["missing type", { events: [event({ type: undefined })] }],
    ["bad event id", { events: [event({ eventId: "abc" })] }],
    ["not a batch", { hello: "world" }],
  ])("refuses %s with 400", async (_case, body) => {
    const { key } = await projectWithKey();
    const res = await send(key, body);
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
  });

  it("refuses bodies over 512 kb", async () => {
    const { key } = await projectWithKey();
    const res = await send(key, { events: [event({ message: "x".repeat(600 * 1024) })] });
    expect(res.status).toBe(413);
  });
});

describe("ingest limits", () => {
  it("gives back the daily count when the queue is down, so a retry is not counted twice", async () => {
    const { project, key } = await projectWithKey("tester");
    const addBulk = vi
      .spyOn(testQueue().queue, "addBulk")
      .mockRejectedValueOnce(new Error("Redis is down"));
    const res = await send(key, { events: [event(), event()] });
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe("QUEUE_UNAVAILABLE");
    expect(await counter(`project:${project.id}`)).toBe(0);
    expect(await counter("testers")).toBe(0);
    addBulk.mockRestore();

    expect((await send(key, { events: [event(), event()] })).status).toBe(202);
    expect(await counter(`project:${project.id}`)).toBe(2);
  });

  it("limits a tester key to 20 events a minute", async () => {
    const { key } = await projectWithKey("tester");
    expect((await send(key, { events: Array.from({ length: 15 }, () => event()) })).status).toBe(
      202,
    );
    const over = await send(key, { events: Array.from({ length: 10 }, () => event()) });
    expect(over.status).toBe(429);
    expect(over.headers["retry-after"]).toBe("60");
  });

  it("stops a project at its daily cap and queues nothing", async () => {
    const { project, key } = await projectWithKey("tester");
    await setCounter(`project:${project.id}`, 195);
    const res = await send(key, { events: Array.from({ length: 10 }, () => event()) });
    expect(res.status).toBe(429);
    expect(await testQueue().queue.getWaitingCount()).toBe(0);
    expect(await counter(`project:${project.id}`)).toBe(195);
  });

  it("stops all testers together, and undoes the project count", async () => {
    const { project, key } = await projectWithKey("tester");
    await setCounter("testers", 995);
    const res = await send(key, { events: Array.from({ length: 10 }, () => event()) });
    expect(res.status).toBe(429);
    expect(await counter(`project:${project.id}`)).toBe(0);
  });

  it("does not count owner projects toward the testers' total", async () => {
    const { key } = await projectWithKey("owner");
    await setCounter("testers", 1000);
    expect((await send(key, { events: [event()] })).status).toBe(202);
  });

  it("refuses a key whose tester account has expired", async () => {
    const { project, key } = await projectWithKey("tester", new Date(Date.now() - 1000));
    const res = await send(key, { events: [event()] });
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe("ACCOUNT_EXPIRED");
    expect(await counter(`project:${project.id}`)).toBe(0);
  });

  it("refuses a tester key whose project has no owner left", async () => {
    const { project, key } = await projectWithKey("tester");
    await db.getRepository(Project).update({ id: project.id }, { createdById: null });
    expect((await send(key, { events: [event()] })).status).toBe(403);
  });

  it("can switch tester ingest off", async () => {
    const paused = testApp(db, { testerIngestEnabled: false });
    const { key } = await projectWithKey("tester");
    const res = await send(key, { events: [event()] }, paused);
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe("INGEST_PAUSED");
  });
});
