import { EVENT_LEVELS } from "@tracepilot/shared";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { ErrorEvent, type StoredFrame } from "../db/entities/event.js";
import { IssueNote } from "../db/entities/issue-note.js";
import { ISSUE_STATUSES, Issue } from "../db/entities/issue.js";
import { notFound } from "../http/errors.js";
import {
  buildTrends,
  decodeCursor,
  encodeCursor,
  escapeLike,
  ISSUE_SORTS,
  trendWindowStart,
  type IssueSort,
} from "./issue-list.js";

export const MAX_ISSUES = 50;
export const RECENT_EVENTS = 10;
export const ISSUE_RELEASE_LIMIT = 10;
export const NOTES_SHOWN = 100;

export const issueListQuery = z
  .object({
    status: z.enum([...ISSUE_STATUSES, "all"]).default("all"),
    level: z.enum(EVENT_LEVELS).optional(),
    release: z.string().trim().min(1).max(100).optional(),
    q: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((value) => value || undefined),
    sort: z.enum(ISSUE_SORTS).default("last_seen"),
    cursor: z.string().min(1).max(300).optional(),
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

const SORT_PROPERTY: Record<IssueSort, string> = {
  last_seen: "i.lastSeen",
  first_seen: "i.firstSeen",
  events: "i.eventCount",
};

const SORT_COLUMN: Record<IssueSort, string> = {
  last_seen: "i.last_seen",
  first_seen: "i.first_seen",
  events: "i.event_count",
};

function sortValueSql(sort: IssueSort): string {
  const column = SORT_COLUMN[sort];
  return sort === "events"
    ? `${column}::text`
    : `(extract(epoch from ${column}) * 1000000)::bigint::text`;
}

function cursorValueSql(sort: IssueSort): string {
  return sort === "events"
    ? "CAST(:cursorValue AS integer)"
    : "(timestamptz 'epoch' + CAST(:cursorValue AS bigint) * interval '1 microsecond')";
}

export async function loadTrends(
  db: DataSource,
  projectId: string,
  issueIds: string[],
  now: Date,
): Promise<Map<string, number[]>> {
  if (issueIds.length === 0) return new Map();
  const rows: { issue_id: string; age: number; count: number }[] = await db.query(
    `SELECT issue_id,
            floor(extract(epoch from ($3::timestamptz - occurred_at)) / 86400)::int AS age,
            count(*)::int AS count
       FROM events
      WHERE project_id = $1
        AND issue_id = ANY($2::uuid[])
        AND occurred_at > $4::timestamptz
        AND occurred_at <= $3::timestamptz
      GROUP BY issue_id, age`,
    [projectId, issueIds, now.toISOString(), trendWindowStart(now).toISOString()],
  );
  return buildTrends(
    issueIds,
    rows.map((row) => ({ issueId: row.issue_id, age: row.age, count: row.count })),
  );
}

export async function listIssues(
  db: DataSource,
  projectId: string,
  query: IssueListQuery,
  now = new Date(),
) {
  const column = SORT_COLUMN[query.sort];
  const builder = db
    .getRepository(Issue)
    .createQueryBuilder("i")
    .addSelect(sortValueSql(query.sort), "sort_value")
    .where("i.project_id = :projectId", { projectId })
    .orderBy(SORT_PROPERTY[query.sort], "DESC")
    .addOrderBy("i.id", "ASC")
    .limit(query.limit + 1);

  if (query.status !== "all") builder.andWhere("i.status = :status", { status: query.status });
  if (query.level) builder.andWhere("i.level = :level", { level: query.level });
  if (query.release) {
    builder.andWhere(
      `EXISTS (SELECT 1 FROM events e
                WHERE e.issue_id = i.id AND e.project_id = i.project_id AND e.release = :release)`,
      { release: query.release },
    );
  }
  if (query.q) {
    builder.andWhere("(i.title ILIKE :q OR i.type ILIKE :q OR i.culprit ILIKE :q)", {
      q: `%${escapeLike(query.q)}%`,
    });
  }
  if (query.cursor) {
    const cursor = decodeCursor(query.cursor, query.sort);
    const value = cursorValueSql(query.sort);
    builder.andWhere(`(${column} < ${value} OR (${column} = ${value} AND i.id > :cursorId))`, {
      cursorValue: cursor.value,
      cursorId: cursor.id,
    });
  }

  const { entities, raw } = await builder.getRawAndEntities<{ sort_value: string }>();
  const page = entities.slice(0, query.limit);
  const last = page.at(-1);
  const lastValue = raw[page.length - 1]?.sort_value;
  const nextCursor =
    entities.length > query.limit && last && lastValue
      ? encodeCursor({ sort: query.sort, value: lastValue, id: last.id })
      : null;

  const trends = await loadTrends(
    db,
    projectId,
    page.map((issue) => issue.id),
    now,
  );
  return {
    issues: page.map((issue) => ({ ...toIssueView(issue), trend: trends.get(issue.id) ?? [] })),
    nextCursor,
  };
}

export async function getIssueDetail(
  db: DataSource,
  projectId: string,
  issueId: string,
  options: { now?: Date; viewerId?: string } = {},
) {
  const now = options.now ?? new Date();
  const issue = await db.getRepository(Issue).findOneBy({ id: issueId, projectId });
  if (!issue) throw notFound("Issue not found");
  const events = await db.getRepository(ErrorEvent).find({
    where: { issueId: issue.id, projectId },
    order: { occurredAt: "DESC", id: "ASC" },
    take: RECENT_EVENTS,
  });
  const [latest] = events;
  const timeline = await loadTrends(db, projectId, [issue.id], now);
  const releaseRows: { release: string }[] = await db.query(
    `SELECT release FROM events
      WHERE issue_id = $1 AND project_id = $2 AND release IS NOT NULL
      GROUP BY release
      ORDER BY max(occurred_at) DESC
      LIMIT $3`,
    [issue.id, projectId, ISSUE_RELEASE_LIMIT],
  );
  return {
    issue: toIssueView(issue),
    timeline: timeline.get(issue.id) ?? [],
    releases: releaseRows.map((row) => row.release),
    notes: (await listNotes(db, projectId, issue.id)).map((note) =>
      toNoteView(note, options.viewerId),
    ),
    latestEvent: latest ? toEventView(latest) : null,
    recentEvents: events.map(toEventSummary),
  };
}

export function toNoteView(note: IssueNote, viewerId?: string) {
  return {
    id: note.id,
    kind: note.kind,
    body: note.body,
    author: note.author,
    mine: viewerId !== undefined && note.userId === viewerId,
    createdAt: note.createdAt.toISOString(),
  };
}

export async function listNotes(db: DataSource, projectId: string, issueId: string) {
  const newest = await db.getRepository(IssueNote).find({
    where: { projectId, issueId },
    order: { createdAt: "DESC", id: "DESC" },
    take: NOTES_SHOWN,
  });
  return newest.reverse();
}
