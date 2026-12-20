import type { DataSource } from "typeorm";

export const FULL_EVENTS_PER_ISSUE = 100;
export const AUDIT_LOG_DAYS = 180;
export const USAGE_COUNTER_DAYS = 35;
export const UNUSED_INVITE_DAYS = 30;
export const BATCH_SIZE = 5_000;

export interface RetentionResult {
  eventsDeleted: number;
  eventsPruned: number;
  refreshTokensDeleted: number;
  invitesDeleted: number;
  usageCountersDeleted: number;
  auditRowsDeleted: number;
}

async function countOf(db: DataSource, sql: string, params: unknown[]): Promise<number> {
  const rows: { n: number }[] = await db.query(
    `WITH gone AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM gone`,
    params,
  );
  return rows[0]?.n ?? 0;
}

async function inBatches(db: DataSource, sql: string, params: unknown[]): Promise<number> {
  let total = 0;
  for (;;) {
    const done = await countOf(db, sql, [...params, BATCH_SIZE]);
    total += done;
    if (done < BATCH_SIZE) return total;
  }
}

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

export function deleteOldEvents(db: DataSource, now: Date): Promise<number> {
  return inBatches(
    db,
    `DELETE FROM events WHERE id IN (
       SELECT e.id FROM events e
         JOIN projects p ON p.id = e.project_id
        WHERE p.kind <> 'demo'
          AND e.occurred_at < $1::timestamptz - make_interval(days => p.retention_days)
        LIMIT $2)`,
    [now],
  );
}

export function pruneOldDetails(db: DataSource, keep = FULL_EVENTS_PER_ISSUE): Promise<number> {
  return inBatches(
    db,
    `UPDATE events SET stack = NULL, context = NULL, pruned = true
      WHERE id IN (
        SELECT id FROM (
          SELECT id, row_number() OVER (
                   PARTITION BY issue_id ORDER BY occurred_at DESC, id DESC) AS place
            FROM events
           WHERE NOT pruned) ranked
         WHERE place > $1
         LIMIT $2)`,
    [keep],
  );
}

export function deleteDeadRefreshFamilies(db: DataSource, now: Date): Promise<number> {
  return countOf(
    db,
    `DELETE FROM refresh_tokens WHERE family_id IN (
       SELECT family_id FROM refresh_tokens GROUP BY family_id HAVING max(expires_at) < $1)`,
    [daysBefore(now, 1)],
  );
}

export function deleteStaleInvites(db: DataSource, now: Date): Promise<number> {
  return countOf(db, "DELETE FROM invites WHERE used_at IS NULL AND expires_at < $1", [
    daysBefore(now, UNUSED_INVITE_DAYS),
  ]);
}

export function deleteOldCounters(db: DataSource, now: Date): Promise<number> {
  return countOf(db, "DELETE FROM usage_counters WHERE day < $1::date", [
    daysBefore(now, USAGE_COUNTER_DAYS).toISOString().slice(0, 10),
  ]);
}

export function deleteOldAudit(db: DataSource, now: Date): Promise<number> {
  return countOf(db, "DELETE FROM audit_log WHERE created_at < $1", [
    daysBefore(now, AUDIT_LOG_DAYS),
  ]);
}

export async function runRetention(db: DataSource, now = new Date()): Promise<RetentionResult> {
  return {
    eventsDeleted: await deleteOldEvents(db, now),
    eventsPruned: await pruneOldDetails(db),
    refreshTokensDeleted: await deleteDeadRefreshFamilies(db, now),
    invitesDeleted: await deleteStaleInvites(db, now),
    usageCountersDeleted: await deleteOldCounters(db, now),
    auditRowsDeleted: await deleteOldAudit(db, now),
  };
}
