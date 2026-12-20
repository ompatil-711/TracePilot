import { randomUUID } from "node:crypto";
import { IsNull, type DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApiKey } from "../db/entities/api-key.js";
import { DemoSession } from "../db/entities/demo-session.js";
import { ErrorEvent } from "../db/entities/event.js";
import { IssueNote } from "../db/entities/issue-note.js";
import { Issue } from "../db/entities/issue.js";
import { Project } from "../db/entities/project.js";
import { createRedis } from "../queue/redis.js";
import { createTestDataSource, resetDatabase, testRedisUrl } from "../test/database.js";
import { silentLogger, TEST_QUEUE_PREFIX } from "../test/helpers.js";
import {
  DEMO_RESET_JOB,
  DEMO_RESET_PATTERN,
  RETENTION_JOB,
  RETENTION_PATTERN,
  TESTER_CLEANUP_JOB,
  TESTER_CLEANUP_PATTERN,
  runMaintenanceJob,
  startMaintenance,
} from "../worker/maintenance.js";
import { processEvent } from "../worker/process-event.js";
import { DEMO_SLUG, ensureDemoProject, rotateDemoKey } from "./demo-project.js";
import { CURRENT_RELEASE, OLD_RELEASE, resetDemo, SEED_PLAN } from "./demo-reset.js";

const DAY = 24 * 60 * 60 * 1000;
const SEED_TIMEOUT = { timeout: 30_000 };
let db: DataSource;
let projectId: string;
const SEED_EVENTS = SEED_PLAN.reduce((sum, plan) => sum + plan.count, 0);

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  projectId = (await ensureDemoProject(db)).id;
});

describe("demo project", () => {
  it("is created once", async () => {
    await ensureDemoProject(db);
    expect(await db.getRepository(Project).countBy({ slug: DEMO_SLUG })).toBe(1);
  });

  it("refuses a non-demo project that took the slug", async () => {
    await db.getRepository(Project).update({ id: projectId }, { kind: "owner" });
    await expect(ensureDemoProject(db)).rejects.toThrow(/not the demo project/);
  });

  it("keeps exactly one active server key", async () => {
    await rotateDemoKey(db, projectId);
    await rotateDemoKey(db, projectId);
    expect(await db.getRepository(ApiKey).countBy({ projectId, revokedAt: IsNull() })).toBe(1);
    expect(await db.getRepository(ApiKey).countBy({ projectId })).toBe(2);
  });
});

describe("resetDemo", SEED_TIMEOUT, () => {
  it("seeds a lived-in project through the real SDK and pipeline", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const result = await resetDemo(db, projectId, now);
    expect(result).toEqual({ issues: SEED_PLAN.length, events: SEED_EVENTS });

    const issues = await db.getRepository(Issue).find({ order: { eventCount: "DESC" } });
    expect(issues).toHaveLength(SEED_PLAN.length);
    expect(issues[0]).toMatchObject({ type: "TypeError", eventCount: 40, status: "open" });
    expect(issues[0]?.firstSeen.toISOString()).toBe("2026-11-29T12:00:00.000Z");

    const byType = (type: string) => issues.find((issue) => issue.type === type);
    expect(byType("LoginError")).toMatchObject({ status: "resolved", eventCount: 6 });
    expect(byType("SyntaxError")?.resolutionNote).toMatch(/webhook body/);
    expect(await db.getRepository(IssueNote).countBy({ projectId, kind: "resolution" })).toBe(
      SEED_PLAN.filter((plan) => plan.note).length,
    );
    expect(byType("ImageResizeWarning")).toMatchObject({ status: "ignored", level: "warning" });
    expect(byType("OrderLockError")).toMatchObject({
      status: "open",
      reopenedCount: 1,
      resolvedAt: null,
    });
    expect(byType("Message")).toMatchObject({ level: "info" });
    expect(new Set(issues.map((issue) => issue.status))).toEqual(
      new Set(["open", "resolved", "ignored"]),
    );

    const events = await db.getRepository(ErrorEvent).find();
    expect(new Set(events.map((event) => event.release))).toEqual(
      new Set([OLD_RELEASE, CURRENT_RELEASE]),
    );
    expect(events.every((event) => now.getTime() - event.occurredAt.getTime() <= 14 * DAY)).toBe(
      true,
    );
    expect(JSON.stringify(events)).not.toContain("hunter2");
  });

  it("removes visitor data and gives the same result every night", async () => {
    await resetDemo(db, projectId);
    const [event] = (await db.getRepository(ErrorEvent).find({ take: 1 })).map((e) => e);
    if (!event) throw new Error("seed missing");
    await processEvent(db, {
      projectId,
      receivedAt: new Date().toISOString(),
      event: {
        eventId: randomUUID(),
        timestamp: new Date().toISOString(),
        level: "error",
        type: "VisitorError",
        message: "made by a visitor",
        stack: [],
        context: {},
        tags: {},
      },
    });
    expect(await db.getRepository(Issue).countBy({ projectId })).toBe(SEED_PLAN.length + 1);

    const again = await resetDemo(db, projectId);
    expect(again).toEqual({ issues: SEED_PLAN.length, events: SEED_EVENTS });
    expect(await db.getRepository(Issue).countBy({ type: "VisitorError" })).toBe(0);
  });

  it("deletes expired demo sessions and keeps active ones", async () => {
    await db.getRepository(DemoSession).insert([
      { tokenHash: "a".repeat(64), ipHash: null, expiresAt: new Date(Date.now() - 1000) },
      { tokenHash: "b".repeat(64), ipHash: null, expiresAt: new Date(Date.now() + 60_000) },
    ]);
    await resetDemo(db, projectId);
    const left = await db.getRepository(DemoSession).find();
    expect(left.map((session) => session.tokenHash)).toEqual(["b".repeat(64)]);
  });
});

describe("maintenance", SEED_TIMEOUT, () => {
  it("runs the demo reset job", async () => {
    await runMaintenanceJob(db, silentLogger, DEMO_RESET_JOB);
    expect(await db.getRepository(Issue).countBy({ projectId })).toBe(SEED_PLAN.length);
  });

  it("schedules the nightly reset and tester cleanup once each, however often it starts", async () => {
    const connection = createRedis(testRedisUrl(), { forWorker: true });
    const first = await startMaintenance({
      db,
      connection,
      logger: silentLogger,
      prefix: TEST_QUEUE_PREFIX,
    });
    await first.close();
    const second = await startMaintenance({
      db,
      connection,
      logger: silentLogger,
      prefix: TEST_QUEUE_PREFIX,
    });
    const schedulers = await second.queue.getJobSchedulers();
    expect(schedulers).toHaveLength(3);
    expect(schedulers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: DEMO_RESET_JOB, pattern: DEMO_RESET_PATTERN }),
        expect.objectContaining({ key: TESTER_CLEANUP_JOB, pattern: TESTER_CLEANUP_PATTERN }),
        expect.objectContaining({ key: RETENTION_JOB, pattern: RETENTION_PATTERN }),
      ]),
    );
    await second.queue.obliterate({ force: true });
    await second.close();
    await connection.quit();
  });
});
