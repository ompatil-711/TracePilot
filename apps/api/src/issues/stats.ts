import type { DataSource } from "typeorm";

export const OVERVIEW_DAYS = 7;
export const RELEASE_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LevelCounts {
  error: number;
  warning: number;
  info: number;
}

export interface DailyRow {
  level: string;
  age: number;
  count: number;
}

function emptyDay(): LevelCounts {
  return { error: 0, warning: 0, info: 0 };
}

function isLevel(level: string): level is keyof LevelCounts {
  return level === "error" || level === "warning" || level === "info";
}

export function buildDaily(rows: readonly DailyRow[], days = OVERVIEW_DAYS): LevelCounts[] {
  const daily = Array.from({ length: days }, emptyDay);
  for (const row of rows) {
    const day = daily[days - 1 - row.age];
    if (!day || row.age < 0 || !isLevel(row.level)) continue;
    day[row.level] += row.count;
  }
  return daily;
}

export function totalOf(day: LevelCounts): number {
  return day.error + day.warning + day.info;
}

export async function projectStats(db: DataSource, projectId: string, now = new Date()) {
  const since = new Date(now.getTime() - OVERVIEW_DAYS * DAY_MS);

  const dailyRows: DailyRow[] = await db.query(
    `SELECT level,
            floor(extract(epoch from ($2::timestamptz - occurred_at)) / 86400)::int AS age,
            count(*)::int AS count
       FROM events
      WHERE project_id = $1 AND occurred_at > $3::timestamptz AND occurred_at <= $2::timestamptz
      GROUP BY level, age`,
    [projectId, now.toISOString(), since.toISOString()],
  );

  const issueRows: {
    open: number;
    resolved: number;
    ignored: number;
    new_issues: number;
  }[] = await db.query(
    `SELECT count(*) FILTER (WHERE status = 'open')::int AS open,
            count(*) FILTER (WHERE status = 'resolved')::int AS resolved,
            count(*) FILTER (WHERE status = 'ignored')::int AS ignored,
            count(*) FILTER (WHERE first_seen > $2::timestamptz)::int AS new_issues
       FROM issues
      WHERE project_id = $1`,
    [projectId, since.toISOString()],
  );

  const releaseRows: { release: string; events: number; last_seen: Date }[] = await db.query(
    `SELECT release, count(*)::int AS events, max(occurred_at) AS last_seen
       FROM events
      WHERE project_id = $1 AND release IS NOT NULL
      GROUP BY release
      ORDER BY last_seen DESC, release ASC
      LIMIT $2`,
    [projectId, RELEASE_LIMIT],
  );

  const daily = buildDaily(dailyRows);
  const issues = issueRows[0];
  return {
    generatedAt: now.toISOString(),
    daily,
    totals: {
      openIssues: issues?.open ?? 0,
      resolvedIssues: issues?.resolved ?? 0,
      ignoredIssues: issues?.ignored ?? 0,
      newIssues7d: issues?.new_issues ?? 0,
      events24h: totalOf(daily[daily.length - 1] ?? emptyDay()),
      events7d: daily.reduce((sum, day) => sum + totalOf(day), 0),
    },
    releases: releaseRows.map((row) => ({
      release: row.release,
      events: row.events,
      lastSeen: new Date(row.last_seen).toISOString(),
    })),
  };
}
