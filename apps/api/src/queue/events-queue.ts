import type { TraceEvent } from "@tracepilot/shared";
import { Queue, type JobsOptions } from "bullmq";
import type { Redis } from "ioredis";

export const EVENTS_QUEUE = "events";

export interface IngestJob {
  projectId: string;
  receivedAt: string;
  event: TraceEvent;
}

export const EVENT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 1000, jitter: 0.5 },
  removeOnComplete: { age: 60 * 60, count: 1000 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
};

export function jobIdFor(projectId: string, eventId: string): string {
  return `${projectId}-${eventId}`;
}

export type EventsQueue = Queue<IngestJob, void, "event">;

export function createEventsQueue(connection: Redis, prefix = "tracepilot"): EventsQueue {
  return new Queue<IngestJob, void, "event">(EVENTS_QUEUE, {
    connection,
    prefix,
    defaultJobOptions: EVENT_JOB_OPTIONS,
  });
}

export async function enqueueEvents(queue: EventsQueue, jobs: IngestJob[]): Promise<void> {
  await queue.addBulk(
    jobs.map((data) => ({
      name: "event" as const,
      data,
      opts: { jobId: jobIdFor(data.projectId, data.event.eventId) },
    })),
  );
}
