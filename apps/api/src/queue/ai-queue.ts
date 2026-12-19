import { Queue, type JobsOptions } from "bullmq";
import type { Redis } from "ioredis";

export const AI_QUEUE = "ai";
export const EMBED_JOB = "embed-issue";

export interface EmbedJob {
  issueId: string;
}

export const AI_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5000, jitter: 0.5 },
  removeOnComplete: { age: 60 * 60, count: 500 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
};

export type AiQueue = Queue<EmbedJob, unknown, typeof EMBED_JOB>;

export type EmbedScheduler = (issueId: string) => Promise<void>;

export function createAiQueue(connection: Redis, prefix = "tracepilot"): AiQueue {
  return new Queue<EmbedJob, unknown, typeof EMBED_JOB>(AI_QUEUE, {
    connection,
    prefix,
    defaultJobOptions: AI_JOB_OPTIONS,
  });
}

export function embedScheduler(queue: AiQueue): EmbedScheduler {
  return async (issueId) => {
    await queue.add(
      EMBED_JOB,
      { issueId },
      { deduplication: { id: `embed-${issueId}`, keepLastIfActive: true } },
    );
  };
}
