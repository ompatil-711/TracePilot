import type { DataSource } from "typeorm";
import { z } from "zod";
import { ErrorEvent, type StoredFrame } from "../db/entities/event.js";
import { ISSUE_STATUSES, Issue } from "../db/entities/issue.js";
import { notFound } from "../http/errors.js";

export const MAX_ISSUES = 50;
export const RECENT_EVENTS = 10;

export const issueListQuery = z
  .object({
    status: z.enum([...ISSUE_STATUSES, "all"]).default("all"),
    limit: z.coerce.number().int().min(1).max(MAX_ISSUES).default(MAX_ISSUES),
  })
  .strict();

export const issueParams = z.object({ issueId: z.uuid() });

export type IssueListQuery = z.output<typeof issueListQuery>;

export function toIssueView(issue: Issue) {
  return {
    id: issue.id,
    title: issue.title,
    type: issue.type,
    culprit: issue.culprit,
    level: issue.level,
    status: issue.status,
    eventCount: issue.eventCount,
    firstSeen: issue.firstSeen.toISOString(),
    lastSeen: issue.lastSeen.toISOString(),
    resolvedAt: issue.resolvedAt?.toISOString() ?? null,
    reopenedCount: issue.reopenedCount,
  };
}

export function toEventView(event: ErrorEvent) {
  return {
    id: event.id,
    eventId: event.eventId,
    occurredAt: event.occurredAt.toISOString(),
    level: event.level,
    message: event.message,
    stack: event.stack ?? ([] as StoredFrame[]),
    context: event.context ?? {},
    tags: event.tags ?? {},
    service: event.service,
    environment: event.environment,
    release: event.release,
  };
}

export function toEventSummary(event: ErrorEvent) {
  return {
    id: event.id,
    occurredAt: event.occurredAt.toISOString(),
    message: event.message,
    release: event.release,
  };
}

export async function listIssues(db: DataSource, projectId: string, query: IssueListQuery) {
  const issues = await db.getRepository(Issue).find({
    where: query.status === "all" ? { projectId } : { projectId, status: query.status },
    order: { lastSeen: "DESC", id: "ASC" },
    take: query.limit,
  });
  return issues.map(toIssueView);
}

export async function getIssueDetail(db: DataSource, projectId: string, issueId: string) {
  const issue = await db.getRepository(Issue).findOneBy({ id: issueId, projectId });
  if (!issue) throw notFound("Issue not found");
  const events = await db.getRepository(ErrorEvent).find({
    where: { issueId: issue.id, projectId },
    order: { occurredAt: "DESC", id: "ASC" },
    take: RECENT_EVENTS,
  });
  const [latest] = events;
  return {
    issue: toIssueView(issue),
    latestEvent: latest ? toEventView(latest) : null,
    recentEvents: events.map(toEventSummary),
  };
}
