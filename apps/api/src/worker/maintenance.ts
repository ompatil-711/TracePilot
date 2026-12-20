import { Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { DataSource } from "typeorm";
import { findDemoProject } from "../demo/demo-project.js";
import { applyDemoAiFile } from "../demo/demo-ai.js";
import { resetDemo } from "../demo/demo-reset.js";
import { deleteExpiredTesters } from "../admin/tester-cleanup.js";
import { runRetention } from "../retention/retention.js";

export const MAINTENANCE_QUEUE = "maintenance";
export const DEMO_RESET_JOB = "demo-reset";
export const DEMO_RESET_PATTERN = "0 3 * * *";
export const TESTER_CLEANUP_JOB = "tester-cleanup";
export const TESTER_CLEANUP_PATTERN = "15 * * * *";
export const RETENTION_JOB = "retention";
export const RETENTION_PATTERN = "45 2 * * *";

export interface MaintenanceDeps {
  db: DataSource;
  connection: Redis;
  logger: Logger;
  prefix?: string;
}

export interface Maintenance {
  queue: Queue;
  worker: Worker;
  close: () => Promise<void>;
}

export async function runMaintenanceJob(db: DataSource, logger: Logger, name: string) {
  if (name === TESTER_CLEANUP_JOB) {
    const deleted = await deleteExpiredTesters(db);
    if (deleted > 0) logger.info({ deleted }, "Expired testers deleted");
    return;
  }
  if (name === RETENTION_JOB) {
    logger.info(await runRetention(db), "Retention job finished");
    return;
  }
  if (name !== DEMO_RESET_JOB) return;
  const project = await findDemoProject(db);
  if (!project) return;
  const result = await resetDemo(db, project.id);
  const ai = await applyDemoAiFile(db, project.id);
  logger.info({ ...result, aiAnswers: ai.explanations }, "Demo project reset");
}

export async function startMaintenance({
  db,
  connection,
  logger,
  prefix = "tracepilot",
}: MaintenanceDeps): Promise<Maintenance> {
  const queue = new Queue(MAINTENANCE_QUEUE, { connection, prefix });
  await queue.upsertJobScheduler(
    DEMO_RESET_JOB,
    { pattern: DEMO_RESET_PATTERN, tz: "UTC" },
    { name: DEMO_RESET_JOB, opts: { removeOnComplete: 10, removeOnFail: 20 } },
  );
  await queue.upsertJobScheduler(
    TESTER_CLEANUP_JOB,
    { pattern: TESTER_CLEANUP_PATTERN, tz: "UTC" },
    { name: TESTER_CLEANUP_JOB, opts: { removeOnComplete: 10, removeOnFail: 20 } },
  );
  await queue.upsertJobScheduler(
    RETENTION_JOB,
    { pattern: RETENTION_PATTERN, tz: "UTC" },
    { name: RETENTION_JOB, opts: { removeOnComplete: 10, removeOnFail: 20 } },
  );
  const worker = new Worker(
    MAINTENANCE_QUEUE,
    async (job) => runMaintenanceJob(db, logger, job.name),
    { connection, prefix, concurrency: 1 },
  );
  worker.on("failed", (job, error) => {
    logger.warn({ job: job?.name, reason: error.message }, "Maintenance job failed");
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "Maintenance worker error");
  });
  return {
    queue,
    worker,
    close: async () => {
      await worker.close();
      await queue.close();
    },
  };
}
