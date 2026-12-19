import { UnrecoverableError, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { DataSource } from "typeorm";
import type { EmbedScheduler } from "../queue/ai-queue.js";
import { EVENTS_QUEUE, type IngestJob } from "../queue/events-queue.js";
import { InvalidJobError, processEvent } from "./process-event.js";

export interface WorkerDeps {
  db: DataSource;
  connection: Redis;
  logger: Logger;
  prefix?: string;
  concurrency?: number;
  lockDuration?: number;
  stalledInterval?: number;
  scheduleEmbed?: EmbedScheduler | undefined;
}

export function startEventsWorker({
  db,
  connection,
  logger,
  prefix = "tracepilot",
  concurrency = 5,
  lockDuration = 30_000,
  stalledInterval = 30_000,
  scheduleEmbed,
}: WorkerDeps): Worker<IngestJob, void, "event"> {
  const worker = new Worker<IngestJob, void, "event">(
    EVENTS_QUEUE,
    async (job) => {
      try {
        const result = await processEvent(db, job.data);
        logger.debug(
          { jobId: job.id, issueId: result.issueId, inserted: result.inserted },
          "Event processed",
        );
        if (result.created && scheduleEmbed) {
          await scheduleEmbed(result.issueId).catch((error: unknown) => {
            logger.warn(
              {
                issueId: result.issueId,
                reason: error instanceof Error ? error.message : "unknown",
              },
              "Could not schedule embedding",
            );
          });
        }
      } catch (error) {
        if (error instanceof InvalidJobError) throw new UnrecoverableError(error.message);
        throw error;
      }
    },
    { connection, prefix, concurrency, lockDuration, stalledInterval, maxStalledCount: 2 },
  );

  worker.on("failed", (job, error) => {
    logger.warn(
      { jobId: job?.id, attempts: job?.attemptsMade, reason: error.message },
      "Event job failed",
    );
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "Worker error");
  });

  return worker;
}
