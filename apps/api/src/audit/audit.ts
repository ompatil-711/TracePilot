import type { EntityManager } from "typeorm";
import { AuditLog } from "../db/entities/audit-log.js";

export interface AuditEntry {
  action: string;
  actorId?: string | null;
  projectId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  ipHash?: string | null;
}

export async function writeAudit(manager: EntityManager, entry: AuditEntry): Promise<void> {
  await manager.insert(AuditLog, {
    action: entry.action,
    actorId: entry.actorId ?? null,
    projectId: entry.projectId ?? null,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    ipHash: entry.ipHash ?? null,
  });
}
