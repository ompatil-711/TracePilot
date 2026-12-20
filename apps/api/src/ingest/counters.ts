import type { Redis } from "ioredis";
import type { EntityManager } from "typeorm";

export async function consumePerMinute(
  redis: Redis,
  key: string,
  amount: number,
  limit: number,
  now = Date.now(),
): Promise<boolean> {
  const bucket = `tracepilot:ingest-minute:${key}:${Math.floor(now / 60_000)}`;
  const results = await redis.multi().incrby(bucket, amount).expire(bucket, 120).exec();
  const total = results?.[0]?.[1];
  return typeof total === "number" && total <= limit;
}

export function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export type UsageKind = "events" | "explain" | "embed";

export async function reserveUsage(
  manager: EntityManager,
  scope: string,
  kind: UsageKind,
  amount: number,
  cap: number,
  day = utcDay(),
): Promise<boolean> {
  if (amount > cap) return false;
  const rows: unknown[] = await manager.query(
    `INSERT INTO usage_counters (scope, kind, day, count)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (scope, kind, day)
     DO UPDATE SET count = usage_counters.count + EXCLUDED.count
     WHERE usage_counters.count + EXCLUDED.count <= $5
     RETURNING count`,
    [scope, kind, day, amount, cap],
  );
  return rows.length === 1;
}

export function reserveDaily(
  manager: EntityManager,
  scope: string,
  amount: number,
  cap: number,
  day = utcDay(),
): Promise<boolean> {
  return reserveUsage(manager, scope, "events", amount, cap, day);
}

export async function releaseUsage(
  manager: EntityManager,
  scope: string,
  kind: UsageKind,
  amount: number,
  day: string,
): Promise<void> {
  await manager.query(
    `UPDATE usage_counters SET count = GREATEST(count - $4, 0)
      WHERE scope = $1 AND kind = $2 AND day = $3`,
    [scope, kind, day, amount],
  );
}
