import { randomUUID } from "node:crypto";
import { fingerprint, redactEvent } from "@tracepilot/pipeline";
import type { Worker } from "bullmq";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ErrorEvent } from "../db/entities/event.js";
import { Issue } from "../db/entities/issue.js";
import { Project } from "../db/entities/project.js";
import { jobIdFor, type IngestJob } from "../queue/events-queue.js";
import { createRedis } from "../queue/redis.js";
import { generateEvents, SCENARIOS, withDuplicates } from "../seed/generate-events.js";
import { createTestDataSource, resetDatabase, testRedisUrl } from "../test/database.js";
import { silentLogger, TEST_QUEUE_PREFIX, testQueue } from "../test/helpers.js";
import { startEventsWorker } from "./events-worker.js";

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
  await testQueue().queue.obliterate({ force: true });
  project = await db.getRepository(Project).save({ name: "Shop", slug: "shop", kind: "owner" });
});

function launchWorker(concurrency = 10) {
  const connection = createRedis(testRedisUrl(), { forWorker: true });
  const worker = startEventsWorker({
    db,
    connection,
    logger: silentLogger,
    prefix: TEST_QUEUE_PREFIX,
    concurrency,
    lockDuration: 2000,
    stalledInterval: 1000,
  });
  return { worker, connection };
}

async function waitFor(check: () => Promise<boolean>, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Timed out waiting");
}

const storedEvents = () => db.getRepository(ErrorEvent).count();

async function queueIsEmpty(): Promise<boolean> {
  const counts = await testQueue().queue.getJobCounts("wait", "active", "delayed", "prioritized");
  return Object.values(counts).every((n) => n === 0);
}

describe("pipeline under load", () => {
  let running: {
    worker: Worker<IngestJob, void, "event">;
    connection: ReturnType<typeof createRedis>;
  }[] = [];

  afterAll(async () => {
    for (const { worker, connection } of running) {
      await worker.close();
      connection.disconnect();
    }
  });

  it("10,000 events with duplicates and a worker crash give exact counts", async () => {
    const total = 10_000;
    const receivedAt = new Date().toISOString();
    const generated = generateEvents({ count: total, seed: 2026 });
    const deliveries = withDuplicates(generated, 0.2);

    const expected = new Map<string, number>();
    for (const { event } of generated) {
      const print = fingerprint(project.id, redactEvent(event));
      expected.set(print, (expected.get(print) ?? 0) + 1);
    }

    const seen = new Set<string>();
    const jobs = deliveries.map(({ event }) => {
      const base = jobIdFor(project.id, event.eventId);
      const jobId = seen.has(base) ? `${base}-copy` : base;
      seen.add(base);
      return {
        name: "event" as const,
        data: { projectId: project.id, receivedAt, event },
        opts: { jobId },
      };
    });
    for (let i = 0; i < jobs.length; i += 1000) {
      await testQueue().queue.addBulk(jobs.slice(i, i + 1000));
    }

    const first = launchWorker();
    await waitFor(async () => (await storedEvents()) >= 3000, 60_000);
    await first.worker.close(true);
    first.connection.disconnect();
    const atCrash = await storedEvents();
    expect(atCrash).toBeLessThan(total);

    const second = launchWorker();
    running = [second];
    await waitFor(async () => (await queueIsEmpty()) && (await storedEvents()) === total, 120_000);

    expect(await storedEvents()).toBe(total);
    const distinct: { n: string }[] = await db.query(
      "SELECT COUNT(DISTINCT event_id) AS n FROM events",
    );
    expect(Number(distinct[0]?.n)).toBe(total);

    const issues = await db.getRepository(Issue).find();
    expect(issues).toHaveLength(SCENARIOS.length);
    for (const issue of issues) {
      expect(issue.eventCount).toBe(expected.get(issue.fingerprint));
    }
    expect(issues.reduce((sum, issue) => sum + issue.eventCount, 0)).toBe(total);
    expect(await testQueue().queue.getFailedCount()).toBe(0);
  }, 200_000);

  it("retries a failing job, then keeps it in the failed set", async () => {
    const [sample] = generateEvents({ count: 1, seed: 9 });
    if (!sample) throw new Error("no event");
    const job = await testQueue().queue.add(
      "event",
      { projectId: randomUUID(), receivedAt: new Date().toISOString(), event: sample.event },
      { attempts: 3, backoff: { type: "fixed", delay: 50 } },
    );
    const worker = running[0] ?? launchWorker(1);
    if (!running.includes(worker)) running.push(worker);

    await waitFor(async () => (await job.getState()) === "failed", 20_000);
    const failed = await testQueue().queue.getJob(job.id ?? "");
    expect(failed?.attemptsMade).toBe(3);
    expect(await db.getRepository(Issue).count()).toBe(0);
  }, 30_000);
});
