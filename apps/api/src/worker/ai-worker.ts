import { AiError, type EmbeddingProvider } from "@tracepilot/ai";
import { UnrecoverableError, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { DataSource } from "typeorm";
import { embedIssue } from "../ai/embed-issue.js";
import { AI_QUEUE, EMBED_JOB, type EmbedJob } from "../queue/ai-queue.js";

export interface AiWorkerDeps {
  db: DataSource;
  connection: Redis;
  logger: Logger;
  embedder: EmbeddingProvider;
  testerAiOn: () => Promise<boolean>;
  prefix?: string;
  concurrency?: number;
  perMinute?: number;
}

export function startAiWorker({
  db,
  connection,
  logger,
  embedder,
  testerAiOn,
  prefix = "tracepilot",
  concurrency = 2,
  perMinute = 60,
}: AiWorkerDeps): Worker<EmbedJob, unknown, typeof EMBED_JOB> {
  const worker = new Worker<EmbedJob, unknown, typeof EMBED_JOB>(
    AI_QUEUE,
    async (job) => {
      if (typeof job.data?.issueId !== "string") throw new UnrecoverableError("Bad embed job");
      try {
        const outcome = await embedIssue({ db, embedder, testerAiOn }, job.data.issueId);
        logger.debug({ jobId: job.id, outcome }, "Embed job done");
        return outcome;
      } catch (error) {
        if (
          error instanceof AiError &&
          (error.kind === "config" || error.kind === "invalid_response")
        ) {
          throw new UnrecoverableError(`AI ${error.kind}: ${error.message}`);
        }
        throw error;
      }
    },
    { connection, prefix, concurrency, limiter: { max: perMinute, duration: 60_000 } },
  );
  worker.on("failed", (job, error) => {
    logger.warn(
      { jobId: job?.id, attempts: job?.attemptsMade, reason: error.message },
      "AI job failed",
    );
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "AI worker error");
  });
  return worker;
}
