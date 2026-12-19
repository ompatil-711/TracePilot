import type { EntityManager } from "typeorm";
import type { ProjectKind } from "../db/entities/project.js";
import { aiStatus, type AiStatus } from "./ai-access.js";

export type ProjectAiStatus = AiStatus | "demo" | "missing";

export interface ProjectAiRow {
  kind: ProjectKind;
  role: "owner" | "tester" | null;
  aiAllowed: boolean | null;
  aiConsentAt: Date | null;
  expiresAt: Date | null;
}

export function projectAiDecision(
  row: ProjectAiRow | undefined,
  testerAiOn: boolean,
  now = new Date(),
): ProjectAiStatus {
  if (!row) return "missing";
  if (row.kind === "demo") return "demo";
  if (row.kind === "owner") return "available";
  if (row.role !== "tester") return "not_allowed";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return "not_allowed";
  return aiStatus(
    { role: "tester", aiAllowed: row.aiAllowed ?? false, aiConsentAt: row.aiConsentAt },
    testerAiOn,
  );
}

export async function projectAiStatus(
  manager: EntityManager,
  projectId: string,
  testerAiOn: () => Promise<boolean>,
  now = new Date(),
): Promise<{ status: ProjectAiStatus; kind: ProjectKind | null }> {
  const rows: ProjectAiRow[] = await manager.query(
    `SELECT p.kind, u.role, u.ai_allowed AS "aiAllowed", u.ai_consent_at AS "aiConsentAt",
            u.expires_at AS "expiresAt"
       FROM projects p
       LEFT JOIN users u ON u.id = p.created_by
      WHERE p.id = $1`,
    [projectId],
  );
  const row = rows[0];
  const needsSwitch = row?.kind === "tester";
  return {
    status: projectAiDecision(row, needsSwitch ? await testerAiOn() : false, now),
    kind: row?.kind ?? null,
  };
}
