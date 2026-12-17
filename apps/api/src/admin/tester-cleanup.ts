import { LessThanOrEqual, type DataSource, type EntityManager } from "typeorm";
import { writeAudit } from "../audit/audit.js";
import { Project } from "../db/entities/project.js";
import { User } from "../db/entities/user.js";

export const MAX_ACTIVE_TESTERS = 10;

export async function countActiveTesters(
  manager: EntityManager,
  now = new Date(),
): Promise<number> {
  const rows: { count: string }[] = await manager.query(
    "SELECT count(*)::text AS count FROM users WHERE role = 'tester' AND expires_at > $1",
    [now],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function deleteTester(
  manager: EntityManager,
  userId: string,
  actorId: string | null,
): Promise<boolean> {
  const user = await manager.findOne(User, {
    where: { id: userId, role: "tester" },
    lock: { mode: "pessimistic_write" },
  });
  if (!user) return false;

  const projects = await manager.find(Project, {
    where: { createdById: userId, kind: "tester" },
    select: { id: true },
  });
  const projectIds = projects.map((project) => project.id);
  if (projectIds.length > 0) {
    await manager.query("DELETE FROM usage_counters WHERE scope = ANY($1::text[])", [
      projectIds.map((id) => `project:${id}`),
    ]);
    await manager.delete(Project, projectIds);
  }
  await manager.delete(User, { id: userId });
  await writeAudit(manager, {
    action: actorId ? "tester.deleted" : "tester.expired_deleted",
    actorId,
    targetType: "user",
    targetId: userId,
  });
  return true;
}

export async function deleteExpiredTesters(db: DataSource, now = new Date()): Promise<number> {
  const expired = await db.getRepository(User).find({
    where: { role: "tester", expiresAt: LessThanOrEqual(now) },
    select: { id: true },
  });
  let deleted = 0;
  for (const { id } of expired) {
    if (await db.transaction((manager) => deleteTester(manager, id, null))) deleted += 1;
  }
  return deleted;
}
