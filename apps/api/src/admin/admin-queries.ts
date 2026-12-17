import { redactString } from "@tracepilot/pipeline";
import type { DataSource } from "typeorm";
import { Invite } from "../db/entities/invite.js";
import { utcDay } from "../ingest/counters.js";
import { ALL_TESTERS_PER_DAY, INGEST_LIMITS } from "../ingest/limits.js";
import type { ProjectKind } from "../db/entities/project.js";
import type { EventsQueue } from "../queue/events-queue.js";

const LIST_LIMIT = 50;
const FAILED_JOBS = 20;
const REASON_LENGTH = 200;

export type InviteStatus = "unused" | "used" | "expired";

export function inviteStatus(
  invite: Pick<Invite, "usedAt" | "expiresAt">,
  now = new Date(),
): InviteStatus {
  if (invite.usedAt) return "used";
  return invite.expiresAt <= now ? "expired" : "unused";
}

export async function listInvites(db: DataSource) {
  const invites = await db.getRepository(Invite).find({
    relations: { usedBy: true },
    order: { createdAt: "DESC" },
    take: LIST_LIMIT,
  });
  return invites.map((invite) => ({
    id: invite.id,
    status: inviteStatus(invite),
    aiAllowed: invite.aiAllowed,
    createdAt: invite.createdAt.toISOString(),
    expiresAt: invite.expiresAt.toISOString(),
    usedAt: invite.usedAt?.toISOString() ?? null,
    usedBy: invite.usedBy?.email ?? null,
  }));
}

interface TesterRow {
  id: string;
  email: string;
  created_at: Date;
  expires_at: Date | null;
  last_login_at: Date | null;
  ai_allowed: boolean;
  ai_consent_at: Date | null;
  projects: number;
  events_today: number;
}

export async function listTesters(db: DataSource) {
  const rows: TesterRow[] = await db.query(
    `SELECT u.id, u.email, u.created_at, u.expires_at, u.last_login_at,
            u.ai_allowed, u.ai_consent_at,
            count(p.id)::int AS projects,
            coalesce(sum(c.count), 0)::int AS events_today
     FROM users u
     LEFT JOIN projects p ON p.created_by = u.id
     LEFT JOIN usage_counters c
       ON c.scope = 'project:' || p.id AND c.kind = 'events' AND c.day = $1
     WHERE u.role = 'tester'
     GROUP BY u.id
     ORDER BY u.created_at DESC
     LIMIT $2`,
    [utcDay(), LIST_LIMIT],
  );
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at?.toISOString() ?? null,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    aiAllowed: row.ai_allowed,
    aiConsentAt: row.ai_consent_at?.toISOString() ?? null,
    projects: row.projects,
    eventsToday: row.events_today,
  }));
}

export async function usageToday(db: DataSource) {
  const day = utcDay();
  const projects: { id: string; name: string; kind: ProjectKind; events: number }[] =
    await db.query(
      `SELECT p.id, p.name, p.kind, c.count AS events
       FROM usage_counters c
       JOIN projects p ON c.scope = 'project:' || p.id
       WHERE c.kind = 'events' AND c.day = $1
       ORDER BY c.count DESC, p.name
       LIMIT $2`,
      [day, LIST_LIMIT],
    );
  const testers: { count: number }[] = await db.query(
    "SELECT count FROM usage_counters WHERE scope = 'testers' AND kind = 'events' AND day = $1",
    [day],
  );
  return {
    day,
    testers: { events: testers[0]?.count ?? 0, limit: ALL_TESTERS_PER_DAY },
    projects: projects.map((project) => ({
      ...project,
      limit: INGEST_LIMITS[project.kind].perDay,
    })),
  };
}

export async function queueStatus(queue: EventsQueue) {
  const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed", "completed");
  const failed = await queue.getFailed(0, FAILED_JOBS - 1);
  return {
    counts: {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
      completed: counts.completed ?? 0,
    },
    failed: failed.map((job) => ({
      id: job.id ?? null,
      projectId: job.data.projectId,
      attempts: job.attemptsMade,
      failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
      reason: redactString(job.failedReason ?? "Unknown").slice(0, REASON_LENGTH),
    })),
  };
}
