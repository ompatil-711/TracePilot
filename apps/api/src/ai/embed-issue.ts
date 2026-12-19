import { createHash } from "node:crypto";
import { embeddingText, type EmbeddingProvider } from "@tracepilot/ai";
import { stackFrameSchema } from "@tracepilot/shared";
import { z } from "zod";
import type { DataSource } from "typeorm";
import { reserveAiCall } from "./ai-limits.js";
import { projectAiStatus } from "./project-ai.js";

export type EmbedOutcome = "embedded" | "unchanged" | "missing" | "not_allowed" | "capped";

export interface EmbedDeps {
  db: DataSource;
  embedder: EmbeddingProvider;
  testerAiOn: () => Promise<boolean>;
}

interface IssueRow {
  projectId: string;
  type: string;
  title: string;
  resolutionNote: string | null;
  embeddingHash: string | null;
  embeddingModel: string | null;
  message: string | null;
  stack: unknown;
}

const stackSchema = z.array(stackFrameSchema).catch([]);

export function embeddingHash(model: string, text: string): string {
  return createHash("sha256").update(`${model}\n${text}`).digest("hex");
}

export function toVectorLiteral(vector: readonly number[]): string {
  if (!vector.every((value) => Number.isFinite(value))) throw new Error("Vector has bad values");
  return `[${vector.join(",")}]`;
}

export async function issueEmbeddingInput(db: DataSource, issueId: string) {
  const rows: IssueRow[] = await db.query(
    `SELECT i.project_id AS "projectId", i.type, i.title, i.resolution_note AS "resolutionNote",
            i.embedding_hash AS "embeddingHash", i.embedding_model AS "embeddingModel",
            e.message, e.stack
       FROM issues i
       LEFT JOIN LATERAL (
         SELECT message, stack FROM events
          WHERE issue_id = i.id
          ORDER BY occurred_at DESC
          LIMIT 1
       ) e ON true
      WHERE i.id = $1`,
    [issueId],
  );
  const issue = rows[0];
  if (!issue) return null;
  const text = embeddingText({
    type: issue.type,
    message: issue.message ?? issue.title,
    stack: stackSchema.parse(issue.stack),
    resolutionNote: issue.resolutionNote,
  });
  return { issue, text };
}

export async function writeEmbedding(
  db: DataSource,
  issueId: string,
  vector: readonly number[],
  model: string,
  hash: string | null,
): Promise<void> {
  await db.query(
    `UPDATE issues
        SET embedding = $2::vector, embedding_model = $3, embedding_hash = $4, embedded_at = now()
      WHERE id = $1`,
    [issueId, toVectorLiteral(vector), model, hash],
  );
}

export async function embedIssue(deps: EmbedDeps, issueId: string): Promise<EmbedOutcome> {
  const { db, embedder } = deps;
  const input = await issueEmbeddingInput(db, issueId);
  if (!input) return "missing";
  const { issue, text } = input;

  const gate = await projectAiStatus(db.manager, issue.projectId, deps.testerAiOn);
  if (gate.status !== "available" || !gate.kind) return "not_allowed";

  const hash = embeddingHash(embedder.model, text);
  if (issue.embeddingHash === hash && issue.embeddingModel === embedder.model) return "unchanged";

  if (!(await reserveAiCall(db.manager, "embed", issue.projectId, gate.kind))) return "capped";

  const vector = await embedder.embed(text);
  await writeEmbedding(db, issueId, vector, embedder.model, hash);
  return "embedded";
}
