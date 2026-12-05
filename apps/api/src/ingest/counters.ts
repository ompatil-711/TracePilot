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

export async function reserveDaily(
  manager: EntityManager,
  scope: string,
  amount: number,
  cap: number,
  day = utcDay(),
): Promise<boolean> {
  if (amount > cap) return false;
  const rows: unknown[] = await manager.query(
    `INSERT INTO usage_counters (scope, kind, day, count)
     VALUES ($1, 'events', $2, $3)
     ON CONFLICT (scope, kind, day)
     DO UPDATE SET count = usage_counters.count + EXCLUDED.count
     WHERE usage_counters.count + EXCLUDED.count <= $4
     RETURNING count`,
    [scope, day, amount, cap],
  );
  return rows.length === 1;
}
