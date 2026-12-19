import { culprit, fingerprint, issueTitle, redactEvent } from "@tracepilot/pipeline";
import { eventSchema } from "@tracepilot/shared";
import type { DataSource } from "typeorm";
import type { IngestJob } from "../queue/events-queue.js";

export const MAX_CLOCK_SKEW_MS = 60 * 60 * 1000;

export interface ProcessResult {
  inserted: boolean;
  issueId: string;
  created: boolean;
}

export class InvalidJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidJobError";
  }
}

export function occurredAt(timestamp: string, receivedAt: string): Date {
  const reported = new Date(timestamp);
  const received = new Date(receivedAt);
  return reported.getTime() > received.getTime() + MAX_CLOCK_SKEW_MS ? received : reported;
}

export async function processEvent(db: DataSource, job: IngestJob): Promise<ProcessResult> {
  const parsed = eventSchema.safeParse(job.event);
  if (!parsed.success || typeof job.projectId !== "string") {
    throw new InvalidJobError("Job does not contain a valid event");
  }
  const event = redactEvent(parsed.data);
  const when = occurredAt(event.timestamp, job.receivedAt);
  const print = fingerprint(job.projectId, event);

  return db.transaction(async (manager) => {
    const createdRows: { id: string }[] = await manager.query(
      `INSERT INTO issues (project_id, fingerprint, title, type, culprit, level, first_seen, last_seen)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       ON CONFLICT (project_id, fingerprint) DO NOTHING
       RETURNING id`,
      [job.projectId, print, issueTitle(event), event.type, culprit(event), event.level, when],
    );
    const created = createdRows.length === 1;
    const issues: { id: string }[] = await manager.query(
      "SELECT id FROM issues WHERE project_id = $1 AND fingerprint = $2 FOR UPDATE",
      [job.projectId, print],
    );
    const issueId = issues[0]?.id;
    if (!issueId) throw new Error("Issue row missing after insert");

    const inserted: { id: string }[] = await manager.query(
      `INSERT INTO events (project_id, issue_id, event_id, occurred_at, received_at, level,
                           message, stack, context, tags, service, environment, release)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (project_id, event_id) DO NOTHING
       RETURNING id`,
      [
        job.projectId,
        issueId,
        event.eventId,
        when,
        job.receivedAt,
        event.level,
        event.message,
        JSON.stringify(event.stack),
        JSON.stringify(event.context),
        JSON.stringify(event.tags),
        event.service ?? null,
        event.environment ?? null,
        event.release ?? null,
      ],
    );
    if (inserted.length === 0) return { inserted: false, issueId, created };

    await manager.query(
      `UPDATE issues SET
         event_count = event_count + 1,
         first_seen = LEAST(first_seen, $2),
         last_seen = GREATEST(last_seen, $2),
         reopened_count = reopened_count
           + CASE WHEN status = 'resolved' AND $2 > resolved_at THEN 1 ELSE 0 END,
         resolved_at = CASE WHEN status = 'resolved' AND $2 > resolved_at THEN NULL ELSE resolved_at END,
         status = CASE WHEN status = 'resolved' AND $2 > resolved_at THEN 'open' ELSE status END
       WHERE id = $1`,
      [issueId, when],
    );
    return { inserted: true, issueId, created };
  });
}
