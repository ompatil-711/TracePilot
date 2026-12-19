import type { EntityManager } from "typeorm";
import type { ProjectKind } from "../db/entities/project.js";
import { reserveUsage, type UsageKind } from "../ingest/counters.js";

export type AiUsageKind = Extract<UsageKind, "embed" | "explain">;

export interface AiLimit {
  perProject: Record<ProjectKind, number>;
  allTesters: number;
  total: number;
}

export const AI_LIMITS: Record<AiUsageKind, AiLimit> = {
  embed: { perProject: { owner: 2000, tester: 100, demo: 0 }, allTesters: 500, total: 1500 },
  explain: { perProject: { owner: 200, tester: 20, demo: 0 }, allTesters: 100, total: 300 },
};

export const AI_TOTAL_SCOPE = "ai:all";
export const AI_TESTERS_SCOPE = "ai:testers";

export async function reserveAiCall(
  manager: EntityManager,
  kind: AiUsageKind,
  projectId: string,
  projectKind: ProjectKind,
  limits: AiLimit = AI_LIMITS[kind],
): Promise<boolean> {
  return manager
    .transaction(async (tx) => {
      const reservations: [string, number][] = [
        [`project:${projectId}`, limits.perProject[projectKind]],
        [AI_TOTAL_SCOPE, limits.total],
      ];
      if (projectKind === "tester") reservations.push([AI_TESTERS_SCOPE, limits.allTesters]);
      for (const [scope, cap] of reservations) {
        if (!(await reserveUsage(tx, scope, kind, 1, cap))) {
          throw new CapReached();
        }
      }
      return true;
    })
    .catch((error: unknown) => {
      if (error instanceof CapReached) return false;
      throw error;
    });
}

class CapReached extends Error {}
