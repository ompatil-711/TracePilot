import { randomUUID } from "node:crypto";
import type { TraceEvent } from "@tracepilot/shared";
import { eventSchema, type TraceEventInput } from "@tracepilot/shared";
import type { Worker } from "bullmq";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApiKey } from "../db/entities/api-key.js";
import { ErrorEvent } from "../db/entities/event.js";
import { Issue } from "../db/entities/issue.js";
import { Project } from "../db/entities/project.js";
import { generateApiKey } from "../keys/api-key-format.js";
import type { IngestJob } from "../queue/events-queue.js";
import { createRedis } from "../queue/redis.js";
import { createTestDataSource, resetDatabase, testRedisUrl } from "../test/database.js";
import { silentLogger, TEST_QUEUE_PREFIX, testApp, testQueue } from "../test/helpers.js";
import { startEventsWorker } from "./events-worker.js";
import { InvalidJobError, occurredAt, processEvent } from "./process-event.js";

let db: DataSource;
let project: Project;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  project = await db
    .getRepository(Project)
    .save({ name: "ZenChat", slug: "zenchat", kind: "owner" });
});

function makeEvent(overrides: Partial<TraceEventInput> = {}): TraceEvent {
  return eventSchema.parse({
    eventId: randomUUID(),
    timestamp: "2026-12-05T10:00:00Z",
    type: "TypeError",
    message: "Cannot read properties of undefined (reading 'id')",
    stack: [{ file: "/app/src/chat/socket.ts", function: "onMessage", line: 42, inApp: true }],
    ...overrides,
  });
}

const jobFor = (event: TraceEvent, receivedAt = "2026-12-05T10:00:01Z"): IngestJob => ({
  projectId: project.id,
  receivedAt,
  event,
});

const issues = () => db.getRepository(Issue).find({ order: { firstSeen: "ASC" } });
const onlyIssue = async () => {
  const all = await issues();
  expect(all).toHaveLength(1);
  return all[0] as Issue;
};

describe("processEvent", () => {
  it("creates an issue and an event", async () => {
    const result = await processEvent(db, jobFor(makeEvent()));
    expect(result.inserted).toBe(true);
    expect(result.created).toBe(true);
    const issue = await onlyIssue();
    expect(issue.eventCount).toBe(1);
    expect(issue.title).toBe("TypeError: Cannot read properties of undefined (reading 'id')");
    expect(issue.culprit).toBe("onMessage (src/chat/socket.ts)");
    expect(await db.getRepository(ErrorEvent).count()).toBe(1);
  });

  it("is safe to run twice: the same job counts once", async () => {
    const job = jobFor(makeEvent());
    await processEvent(db, job);
    const again = await processEvent(db, job);
    expect(again.inserted).toBe(false);
    expect(again.created).toBe(false);
    expect((await onlyIssue()).eventCount).toBe(1);
    expect(await db.getRepository(ErrorEvent).count()).toBe(1);
  });

  it("groups the same error from different requests", async () => {
    await processEvent(db, jobFor(makeEvent({ message: "No chat 'room_123abc'" })));
    await processEvent(db, jobFor(makeEvent({ message: "No chat 'room_999zzz'" })));
    expect((await onlyIssue()).eventCount).toBe(2);
  });

  it("keeps different errors apart", async () => {
    await processEvent(db, jobFor(makeEvent()));
    await processEvent(db, jobFor(makeEvent({ type: "RangeError" })));
    expect(await issues()).toHaveLength(2);
  });

  it("tracks first and last seen even when events arrive out of order", async () => {
    await processEvent(
      db,
      jobFor(makeEvent({ timestamp: "2026-12-05T12:00:00Z" }), "2026-12-05T12:00:01Z"),
    );
    await processEvent(
      db,
      jobFor(makeEvent({ timestamp: "2026-12-05T09:00:00Z" }), "2026-12-05T12:00:02Z"),
    );
    const issue = await onlyIssue();
    expect(issue.firstSeen.toISOString()).toBe("2026-12-05T09:00:00.000Z");
    expect(issue.lastSeen.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });

  it("reopens a resolved issue when the error comes back", async () => {
    const first = await processEvent(db, jobFor(makeEvent({ timestamp: "2026-12-05T10:00:00Z" })));
    await db
      .getRepository(Issue)
      .update(
        { id: first.issueId },
        { status: "resolved", resolvedAt: new Date("2026-12-05T11:00:00Z") },
      );
    await processEvent(
      db,
      jobFor(makeEvent({ timestamp: "2026-12-05T12:00:00Z" }), "2026-12-05T12:00:01Z"),
    );
    const issue = await onlyIssue();
    expect(issue.status).toBe("open");
    expect(issue.reopenedCount).toBe(1);
    expect(issue.resolvedAt).toBeNull();
  });

  it("does not reopen for a late copy of an event from before the fix", async () => {
    const first = await processEvent(db, jobFor(makeEvent()));
    await db
      .getRepository(Issue)
      .update(
        { id: first.issueId },
        { status: "resolved", resolvedAt: new Date("2026-12-05T11:00:00Z") },
      );
    await processEvent(
      db,
      jobFor(makeEvent({ timestamp: "2026-12-05T10:30:00Z" }), "2026-12-05T11:30:00Z"),
    );
    const issue = await onlyIssue();
    expect(issue.status).toBe("resolved");
    expect(issue.eventCount).toBe(2);
  });

  it("keeps ignored issues ignored but still counts", async () => {
    const first = await processEvent(db, jobFor(makeEvent()));
    await db.getRepository(Issue).update({ id: first.issueId }, { status: "ignored" });
    await processEvent(db, jobFor(makeEvent()));
    const issue = await onlyIssue();
    expect(issue.status).toBe("ignored");
    expect(issue.eventCount).toBe(2);
  });

  it("redacts again before saving", async () => {
    const raw = { ...makeEvent(), message: "No user om@example.com" };
    await processEvent(db, jobFor(raw));
    const stored = await db.getRepository(ErrorEvent).findOneByOrFail({ projectId: project.id });
    expect(stored.message).toBe("No user [REDACTED]");
  });

  it("uses the receive time when the app's clock is far in the future", () => {
    expect(occurredAt("2030-01-01T00:00:00Z", "2026-12-05T10:00:00Z").toISOString()).toBe(
      "2026-12-05T10:00:00.000Z",
    );
    expect(occurredAt("2026-12-05T10:30:00Z", "2026-12-05T10:00:00Z").toISOString()).toBe(
      "2026-12-05T10:30:00.000Z",
    );
  });

  it("refuses a broken job", async () => {
    const broken = { projectId: project.id, receivedAt: "x", event: { hello: 1 } } as unknown;
    await expect(processEvent(db, broken as IngestJob)).rejects.toBeInstanceOf(InvalidJobError);
  });

  it("gives one issue and the right count when 20 copies are processed at the same time", async () => {
    const jobs = Array.from({ length: 20 }, () => jobFor(makeEvent()));
    const repeated = [...jobs, ...jobs.slice(0, 5)];
    await Promise.all(repeated.map((job) => processEvent(db, job)));
    expect((await onlyIssue()).eventCount).toBe(20);
    expect(await db.getRepository(ErrorEvent).count()).toBe(20);
  });
});

describe("worker end to end", () => {
  let worker: Worker<IngestJob, void, "event">;
  const connection = createRedis(testRedisUrl(), { forWorker: true });

  beforeAll(() => {
    worker = startEventsWorker({ db, connection, logger: silentLogger, prefix: TEST_QUEUE_PREFIX });
  });

  afterAll(async () => {
    await worker.close();
    await connection.quit();
  });

  beforeEach(async () => {
    await testQueue().queue.obliterate({ force: true });
  });

  async function waitFor<T>(check: () => Promise<T | undefined>, ms = 8000): Promise<T> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const value = await check();
      if (value !== undefined) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("Timed out waiting");
  }

  it("turns an ingested batch into issues", async () => {
    const key = generateApiKey();
    await db.getRepository(ApiKey).save({
      projectId: project.id,
      name: "test",
      prefix: key.prefix,
      keyHash: key.hash,
      lastUsedAt: null,
      revokedAt: null,
    });
    const events = [makeEvent(), makeEvent(), makeEvent({ type: "RangeError" })];
    const res = await request(testApp(db))
      .post("/v1/ingest")
      .set("X-Api-Key", key.key)
      .send({ events });
    expect(res.status).toBe(202);

    const stored = await waitFor(async () => {
      const count = await db.getRepository(ErrorEvent).count();
      return count === 3 ? count : undefined;
    });
    expect(stored).toBe(3);
    const all = await issues();
    expect(all.map((issue) => issue.eventCount).sort()).toEqual([1, 2]);
  });

  it("does not retry a broken job", async () => {
    const job = await testQueue().queue.add("event", {
      projectId: project.id,
      receivedAt: "x",
      event: { hello: 1 } as unknown as TraceEvent,
    });
    const failed = await waitFor(async () => {
      const state = await job.getState();
      return state === "failed" ? state : undefined;
    });
    expect(failed).toBe("failed");
    const fresh = await testQueue().queue.getJob(job.id ?? "");
    expect(fresh?.attemptsMade).toBe(1);
  });
});
