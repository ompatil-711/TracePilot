import { setTimeout as sleep } from "node:timers/promises";
import { embedIssue, type EmbedDeps, type EmbedOutcome } from "./embed-issue.js";

export interface ReembedOptions {
  projectId?: string | undefined;
  limit?: number;
  delayMs?: number;
}

export type ReembedReport = Record<EmbedOutcome, number>;

export async function reembedIssues(
  deps: EmbedDeps,
  { projectId, limit = 500, delayMs = 0 }: ReembedOptions = {},
): Promise<ReembedReport> {
  const rows: { id: string }[] = await deps.db.query(
    `SELECT i.id FROM issues i
       JOIN projects p ON p.id = i.project_id
      WHERE p.kind <> 'demo'
        AND ($1::uuid IS NULL OR i.project_id = $1)
        AND (i.embedding IS NULL OR i.embedding_model IS DISTINCT FROM $2)
      ORDER BY i.last_seen DESC
      LIMIT $3`,
    [projectId ?? null, deps.embedder.model, limit],
  );
  const report: ReembedReport = {
    embedded: 0,
    unchanged: 0,
    missing: 0,
    not_allowed: 0,
    capped: 0,
  };
  for (const [index, row] of rows.entries()) {
    const outcome = await embedIssue(deps, row.id);
    report[outcome] += 1;
    if (outcome === "capped") break;
    if (delayMs > 0 && index < rows.length - 1) await sleep(delayMs);
  }
  return report;
}
