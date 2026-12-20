import { redactEvent } from "@tracepilot/pipeline";
import { ingestBatchSchema, type TraceEvent } from "@tracepilot/shared";
import express, { Router } from "express";
import type { Redis } from "ioredis";
import type { DataSource } from "typeorm";
import { AppError } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { apiKeyOf, requireApiKey } from "../keys/require-api-key.js";
import { enqueueEvents, type EventsQueue } from "../queue/events-queue.js";
import { consumePerMinute, releaseUsage, reserveDaily, utcDay } from "./counters.js";
import { ALL_TESTERS_PER_DAY, INGEST_LIMITS } from "./limits.js";

export const INGEST_BODY_LIMIT = "512kb";

export interface IngestDeps {
  db: DataSource;
  redis: Redis;
  queue: EventsQueue;
  testerIngestOpen: () => Promise<boolean>;
}

const tooMany = (message: string) => new AppError(429, "RATE_LIMITED", message);

function uniqueById(events: TraceEvent[]): TraceEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => !seen.has(event.eventId) && seen.add(event.eventId));
}

export function ingestRouter({ db, redis, queue, testerIngestOpen }: IngestDeps): Router {
  const router = Router();

  router.post(
    "/",
    requireApiKey(db),
    express.json({ limit: INGEST_BODY_LIMIT }),
    async (req, res) => {
      const key = apiKeyOf(req);
      if (key.projectKind === "tester" && !(await testerIngestOpen())) {
        throw new AppError(503, "INGEST_PAUSED", "Tester ingest is switched off for now");
      }

      const events = uniqueById(validate(ingestBatchSchema, req.body).events);
      const limit = INGEST_LIMITS[key.projectKind];

      if (!(await consumePerMinute(redis, key.keyId, events.length, limit.perMinute))) {
        res.setHeader("Retry-After", "60");
        throw tooMany("Too many events this minute for this key");
      }

      const receivedAt = new Date().toISOString();
      const jobs = events.map((event) => ({
        projectId: key.projectId,
        receivedAt,
        event: redactEvent(event),
      }));

      const day = utcDay();
      const scopes = [`project:${key.projectId}`];
      if (key.projectKind === "tester") scopes.push("testers");
      await db.transaction(async (manager) => {
        if (!(await reserveDaily(manager, scopes[0]!, jobs.length, limit.perDay, day))) {
          throw tooMany("Daily event limit reached for this project");
        }
        if (
          key.projectKind === "tester" &&
          !(await reserveDaily(manager, "testers", jobs.length, ALL_TESTERS_PER_DAY, day))
        ) {
          throw tooMany("Daily event limit reached for all testers");
        }
      });

      try {
        await enqueueEvents(queue, jobs);
      } catch (error) {
        req.log.error({ err: error }, "Could not enqueue events");
        await db.transaction(async (manager) => {
          for (const scope of scopes) {
            await releaseUsage(manager, scope, "events", jobs.length, day);
          }
        });
        throw new AppError(503, "QUEUE_UNAVAILABLE", "Events could not be accepted, try again");
      }

      res.status(202).json({ accepted: jobs.length });
    },
  );

  return router;
}
