import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  AiError,
  EMBEDDING_DIMENSIONS,
  EXPLANATION_BASES,
  EXPLAIN_PROMPT_VERSION,
  modelAnswerSchema,
  resolveCitations,
  type EmbeddingProvider,
  type LlmProvider,
} from "@tracepilot/ai";
import { fingerprint, redactEvent } from "@tracepilot/pipeline";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { issueEmbeddingInput, writeEmbedding } from "../ai/embed-issue.js";
import { preparePrompt } from "../ai/explain-issue.js";
import { collectEvents, SEED_PLAN } from "./demo-reset.js";

export const DEMO_AI_FILE = new URL("../../data/demo-ai.json", import.meta.url);

const citationSchema = z.object({
  source: z.string().min(1).max(50),
  why: z.string().min(1).max(300),
});

const entrySchema = z.object({
  embedding: z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS),
  explanation: z.object({
    basis: z.enum(EXPLANATION_BASES),
    summary: z.string().min(1).max(600),
    likelyCause: z.string().min(1).max(800),
    suggestedFixes: z.array(z.string().min(1).max(400)).min(1).max(5),
    confidence: z.enum(["low", "medium", "high"]),
    citations: z.array(citationSchema).max(5),
  }),
});

export const demoAiFileSchema = z.object({
  version: z.literal(1),
  generatedAt: z.iso.datetime(),
  embedModel: z.string().min(1).max(100),
  llmModel: z.string().min(1).max(100),
  promptVersion: z.string().min(1).max(32),
  issues: z.record(z.string().min(1).max(50), entrySchema),
});

export type DemoAiFile = z.output<typeof demoAiFileSchema>;
export type DemoAiEntry = z.output<typeof entrySchema>;

export interface DemoIssueRef {
  id: string;
  title: string;
}

export async function readDemoAi(file: URL = DEMO_AI_FILE): Promise<DemoAiFile | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return demoAiFileSchema.parse(JSON.parse(text));
}

export async function demoIssueIds(
  db: DataSource,
  projectId: string,
  now = new Date(),
): Promise<Map<string, DemoIssueRef>> {
  const prints = new Map<string, string>();
  for (const plan of SEED_PLAN) {
    const [first] = await collectEvents({ ...plan, count: 1 }, now);
    if (first) prints.set(fingerprint(projectId, redactEvent(first)), plan.source);
  }
  const rows: { id: string; title: string; fingerprint: string }[] = await db.query(
    `SELECT id, title, fingerprint FROM issues WHERE project_id = $1 AND fingerprint = ANY($2)`,
    [projectId, [...prints.keys()]],
  );
  const bySource = new Map<string, DemoIssueRef>();
  for (const row of rows) {
    const source = prints.get(row.fingerprint);
    if (source) bySource.set(source, { id: row.id, title: row.title });
  }
  return bySource;
}

function pregeneratedHash(file: DemoAiFile, source: string): string {
  return createHash("sha256")
    .update(`pregenerated\n${file.llmModel}\n${file.promptVersion}\n${source}`)
    .digest("hex");
}

export async function applyDemoAi(
  db: DataSource,
  projectId: string,
  file: DemoAiFile,
  now = new Date(),
): Promise<{ vectors: number; explanations: number }> {
  const issues = await demoIssueIds(db, projectId, now);
  let vectors = 0;
  let explanations = 0;
  for (const [source, entry] of Object.entries(file.issues)) {
    const issue = issues.get(source);
    if (!issue) continue;
    await writeEmbedding(db, issue.id, entry.embedding, file.embedModel, null);
    vectors += 1;

    const citations = entry.explanation.citations.flatMap((citation) => {
      const cited = issues.get(citation.source);
      return cited && cited.id !== issue.id
        ? [{ issueId: cited.id, title: cited.title, why: citation.why }]
        : [];
    });
    const inserted: unknown[] = await db.query(
      `INSERT INTO ai_explanations
         (project_id, issue_id, model, prompt_version, input_hash, response,
          evidence_issue_ids, pregenerated)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::uuid[], true)
       ON CONFLICT (issue_id, input_hash) DO NOTHING
       RETURNING id`,
      [
        projectId,
        issue.id,
        file.llmModel,
        file.promptVersion,
        pregeneratedHash(file, source),
        JSON.stringify({ ...entry.explanation, citations }),
        citations.map((citation) => citation.issueId),
      ],
    );
    explanations += inserted.length;
  }
  return { vectors, explanations };
}

let cachedFile: Promise<DemoAiFile | null> | undefined;

export async function applyDemoAiFile(
  db: DataSource,
  projectId: string,
): Promise<{ vectors: number; explanations: number }> {
  cachedFile ??= readDemoAi();
  const file = await cachedFile;
  if (!file) return { vectors: 0, explanations: 0 };
  return applyDemoAi(db, projectId, file);
}

export interface GenerateDemoAiDeps {
  db: DataSource;
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  delayMs?: number;
  attempts?: number;
  log?: (line: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withRetry<T>(task: () => Promise<T>, attempts: number, delayMs: number) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const retryable =
        error instanceof AiError && (error.kind === "unavailable" || error.kind === "quota");
      if (!retryable || attempt >= attempts) throw error;
      await sleep(delayMs * attempt);
    }
  }
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export async function generateDemoAi(
  deps: GenerateDemoAiDeps,
  projectId: string,
  now = new Date(),
): Promise<DemoAiFile> {
  const { db, embedder, llm } = deps;
  const delayMs = deps.delayMs ?? 0;
  const attempts = deps.attempts ?? 3;
  const log = deps.log ?? (() => undefined);
  const issues = await demoIssueIds(db, projectId, now);
  const sourceOf = new Map([...issues].map(([source, issue]) => [issue.id, source]));

  const embeddings = new Map<string, number[]>();
  for (const [source, issue] of issues) {
    const input = await issueEmbeddingInput(db, issue.id);
    if (!input) continue;
    const vector = (await withRetry(() => embedder.embed(input.text), attempts, delayMs)).map(
      round,
    );
    await writeEmbedding(db, issue.id, vector, embedder.model, null);
    embeddings.set(source, vector);
    log(`embedded ${source}`);
    if (delayMs > 0) await sleep(delayMs);
  }

  const result: DemoAiFile["issues"] = {};
  for (const [source, issue] of issues) {
    const embedding = embeddings.get(source);
    if (!embedding) continue;
    const { system, prompt, evidence } = await preparePrompt(db, projectId, issue.id);
    const answer = await withRetry(
      () => llm.generate({ system, prompt, schema: modelAnswerSchema }),
      attempts,
      delayMs,
    );
    const { explanation } = resolveCitations(answer, evidence);
    result[source] = {
      embedding,
      explanation: {
        ...explanation,
        citations: explanation.citations.flatMap((citation) => {
          const cited = sourceOf.get(citation.issueId);
          return cited ? [{ source: cited, why: citation.why }] : [];
        }),
      },
    };
    log(`explained ${source} (${explanation.citations.length} citations)`);
    if (delayMs > 0) await sleep(delayMs);
  }

  return demoAiFileSchema.parse({
    version: 1,
    generatedAt: now.toISOString(),
    embedModel: embedder.model,
    llmModel: llm.model,
    promptVersion: EXPLAIN_PROMPT_VERSION,
    issues: result,
  });
}
