import { createHash } from "node:crypto";
import {
  AiError,
  buildExplainPrompt,
  EXPLAIN_PROMPT_VERSION,
  EXPLANATION_BASES,
  modelAnswerSchema,
  rankEvidence,
  resolveCitations,
  type ExplainEvidence,
  type Explanation,
  type LlmProvider,
} from "@tracepilot/ai";
import { stackFrameSchema } from "@tracepilot/shared";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { AiExplanation } from "../db/entities/ai-explanation.js";
import { AppError, notFound } from "../http/errors.js";
import { reserveAiCall } from "./ai-limits.js";
import { projectAiStatus, type ProjectAiStatus } from "./project-ai.js";
import { findSimilarIssues } from "./similar-issues.js";

export interface ExplainDeps {
  db: DataSource;
  llm: LlmProvider | undefined;
  testerAiOn: () => Promise<boolean>;
}

export type AiAvailability = ProjectAiStatus | "off";

export interface ExplanationView {
  id: string;
  model: string;
  promptVersion: string;
  pregenerated: boolean;
  createdAt: string;
  explanation: Explanation;
}

export interface ExplainState {
  availability: AiAvailability;
  explanation: ExplanationView | null;
  stale: boolean;
}

interface IssueRow {
  type: string;
  title: string;
  level: string;
  culprit: string | null;
  eventCount: number;
  message: string | null;
  stack: unknown;
}

const stackSchema = z.array(stackFrameSchema).catch([]);

const storedSchema = z.object({
  basis: z.enum(EXPLANATION_BASES).default("past_issues"),
  summary: z.string(),
  likelyCause: z.string(),
  suggestedFixes: z.array(z.string()),
  confidence: z.enum(["low", "medium", "high"]),
  citations: z.array(z.object({ issueId: z.string(), title: z.string(), why: z.string() })),
});

const UNAVAILABLE_MESSAGE: Record<Exclude<AiAvailability, "available" | "missing">, string> = {
  off: "AI is turned off on this server.",
  demo: "The demo shows saved AI answers only.",
  not_allowed: "Live AI is not allowed for this account.",
  needs_consent: "Live AI needs your consent first. Turn it on in project settings.",
  switched_off: "Live AI for testers is switched off right now.",
};

export function explainInputHash(model: string, system: string, prompt: string): string {
  return createHash("sha256")
    .update(`${model}\n${EXPLAIN_PROMPT_VERSION}\n${system}\n${prompt}`)
    .digest("hex");
}

function toView(row: AiExplanation): ExplanationView {
  return {
    id: row.id,
    model: row.model,
    promptVersion: row.promptVersion,
    pregenerated: row.pregenerated,
    createdAt: row.createdAt.toISOString(),
    explanation: storedSchema.parse(row.response),
  };
}

async function loadIssue(db: DataSource, projectId: string, issueId: string): Promise<IssueRow> {
  const rows: IssueRow[] = await db.query(
    `SELECT i.type, i.title, i.level, i.culprit, i.event_count AS "eventCount", e.message, e.stack
       FROM issues i
       LEFT JOIN LATERAL (
         SELECT message, stack FROM events
          WHERE issue_id = i.id AND project_id = i.project_id
          ORDER BY occurred_at DESC
          LIMIT 1
       ) e ON true
      WHERE i.id = $1 AND i.project_id = $2`,
    [issueId, projectId],
  );
  const [row] = rows;
  if (!row) throw notFound("Issue not found");
  return row;
}

export async function preparePrompt(db: DataSource, projectId: string, issueId: string) {
  const issue = await loadIssue(db, projectId, issueId);
  const similar = await findSimilarIssues(db, projectId, issueId);
  const evidence: ExplainEvidence[] = rankEvidence(
    similar.similar.map((item) => ({
      issueId: item.id,
      title: item.title,
      status: item.status,
      similarity: item.similarity,
      resolution: item.resolution,
    })),
  );
  const { system, prompt } = buildExplainPrompt(
    {
      type: issue.type,
      level: issue.level,
      message: issue.message ?? issue.title,
      culprit: issue.culprit,
      stack: stackSchema.parse(issue.stack),
      eventCount: issue.eventCount,
    },
    evidence,
  );
  return { system, prompt, evidence };
}

async function availabilityOf(deps: ExplainDeps, projectId: string) {
  const gate = await projectAiStatus(deps.db.manager, projectId, deps.testerAiOn);
  const availability: AiAvailability = deps.llm ? gate.status : "off";
  return { availability, kind: gate.kind };
}

async function latest(db: DataSource, projectId: string, issueId: string) {
  return db.getRepository(AiExplanation).findOne({
    where: { projectId, issueId },
    order: { createdAt: "DESC", id: "DESC" },
  });
}

export async function getExplainState(
  deps: ExplainDeps,
  projectId: string,
  issueId: string,
): Promise<ExplainState> {
  const { db, llm } = deps;
  await loadIssue(db, projectId, issueId);
  const { availability } = await availabilityOf(deps, projectId);
  const row = await latest(db, projectId, issueId);
  if (!row) return { availability, explanation: null, stale: false };
  let stale = false;
  if (llm && availability === "available" && !row.pregenerated) {
    const { system, prompt } = await preparePrompt(db, projectId, issueId);
    stale = row.inputHash !== explainInputHash(llm.model, system, prompt);
  }
  return { availability, explanation: toView(row), stale };
}

export async function getDemoExplainState(
  db: DataSource,
  projectId: string,
  issueId: string,
): Promise<ExplainState> {
  await loadIssue(db, projectId, issueId);
  const row = await db.getRepository(AiExplanation).findOne({
    where: { projectId, issueId, pregenerated: true },
    order: { createdAt: "DESC", id: "DESC" },
  });
  return { availability: "demo", explanation: row ? toView(row) : null, stale: false };
}

function aiFailure(error: AiError): AppError {
  if (error.kind === "invalid_response") {
    return new AppError(
      502,
      "AI_BAD_RESPONSE",
      "The AI gave an answer we could not use. Try again.",
    );
  }
  if (error.kind === "config") {
    return new AppError(503, "AI_UNAVAILABLE", "The AI service is not set up correctly.");
  }
  return new AppError(503, "AI_BUSY", "The AI service is busy. Try again in a minute.");
}

export async function explainIssue(
  deps: ExplainDeps,
  projectId: string,
  issueId: string,
): Promise<{ explanation: ExplanationView; cached: boolean; droppedCitations: number }> {
  const { db } = deps;
  await loadIssue(db, projectId, issueId);
  const { availability, kind } = await availabilityOf(deps, projectId);
  const llm = deps.llm;
  if (availability === "missing") throw notFound("Issue not found");
  if (availability !== "available" || !llm || !kind) {
    const reason = availability === "available" ? "off" : availability;
    throw new AppError(403, "AI_NOT_AVAILABLE", UNAVAILABLE_MESSAGE[reason], {
      availability: reason,
    });
  }

  const { system, prompt, evidence } = await preparePrompt(db, projectId, issueId);
  const inputHash = explainInputHash(llm.model, system, prompt);
  const repo = db.getRepository(AiExplanation);
  const cached = await repo.findOneBy({ issueId, inputHash, projectId });
  if (cached) return { explanation: toView(cached), cached: true, droppedCitations: 0 };

  if (!(await reserveAiCall(db.manager, "explain", projectId, kind))) {
    throw new AppError(429, "AI_LIMIT", "Today's AI limit is used up. Try again tomorrow.");
  }

  let answer;
  try {
    answer = await llm.generate({ system, prompt, schema: modelAnswerSchema });
  } catch (error) {
    if (error instanceof AiError) throw aiFailure(error);
    throw error;
  }
  const { explanation, dropped } = resolveCitations(answer, evidence);

  await db.query(
    `INSERT INTO ai_explanations
       (project_id, issue_id, model, prompt_version, input_hash, response, evidence_issue_ids)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::uuid[])
     ON CONFLICT (issue_id, input_hash) DO NOTHING`,
    [
      projectId,
      issueId,
      llm.model,
      EXPLAIN_PROMPT_VERSION,
      inputHash,
      JSON.stringify(explanation),
      evidence.map((item) => item.issueId),
    ],
  );
  const saved = await repo.findOneByOrFail({ issueId, inputHash, projectId });
  return { explanation: toView(saved), cached: false, droppedCitations: dropped };
}
