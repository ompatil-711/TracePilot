import {
  AiError,
  buildExplainPrompt,
  cosineSimilarity,
  embeddingText,
  EXPLAIN_PROMPT_VERSION,
  modelAnswerSchema,
  rankEvidence,
  resolveCitations,
  type EmbeddingProvider,
  type ExplainEvidence,
  type LlmProvider,
} from "@tracepilot/ai";
import {
  EVAL_PAST,
  EVAL_QUERIES,
  evalStack,
  type EvalIssue,
  type EvalQuery,
} from "../seed/ai-eval-set.js";
import {
  hitAtK,
  pickThreshold,
  rankBySimilarity,
  summariseModel,
  sweepThresholds,
  thresholdRow,
  type AnswerRecord,
  type ModelSummary,
  type RetrievalCase,
  type ThresholdRow,
} from "./eval-metrics.js";
import { withRetry as retry } from "./retry.js";
import { MIN_SIMILARITY, SIMILAR_LIMIT } from "./similar-issues.js";

export interface EvalDeps {
  embedder: EmbeddingProvider;
  llms: LlmProvider[];
  delayMs?: number;
  attempts?: number;
  threshold?: number;
  log?: (line: string) => void;
  clock?: () => number;
}

export interface EvalReport {
  version: 1;
  generatedAt: string;
  embedModel: string;
  promptVersion: string;
  pastIssues: number;
  queries: number;
  retrieval: {
    hitAt1: number;
    hitAt3: number;
    hitAt3AboveThreshold: number;
    current: ThresholdRow;
    best: ThresholdRow;
    usedThreshold: number;
    sweep: ThresholdRow[];
    cases: RetrievalCase[];
  };
  models: { summary: ModelSummary; records: AnswerRecord[] }[];
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function titleOf(issue: { type: string; message: string }): string {
  return `${issue.type}: ${issue.message}`.slice(0, 300);
}

function pastText(issue: EvalIssue): string {
  return embeddingText({
    type: issue.type,
    message: issue.message,
    stack: evalStack(issue.frames),
    resolutionNote: issue.resolution ?? null,
  });
}

function queryText(query: EvalQuery): string {
  return embeddingText({
    type: query.type,
    message: query.message,
    stack: evalStack(query.frames),
  });
}

function evidenceFor(retrieval: RetrievalCase, threshold: number): ExplainEvidence[] {
  const byId = new Map(EVAL_PAST.map((issue) => [issue.id, issue]));
  return rankEvidence(
    retrieval.ranked
      .filter((entry) => entry.similarity >= threshold)
      .slice(0, SIMILAR_LIMIT)
      .flatMap((entry) => {
        const issue = byId.get(entry.id);
        return issue
          ? [
              {
                issueId: issue.id,
                title: titleOf(issue),
                status: issue.status,
                similarity: entry.similarity,
                resolution: issue.resolution ?? null,
              },
            ]
          : [];
      }),
  );
}

function outcomeOf(error: unknown): AnswerRecord["outcome"] {
  if (error instanceof AiError) {
    return error.kind === "invalid_response" ? "invalid_response" : error.kind;
  }
  return "unavailable";
}

export async function runEvaluation(deps: EvalDeps, now = new Date()): Promise<EvalReport> {
  const delayMs = deps.delayMs ?? 0;
  const attempts = deps.attempts ?? 3;
  const log = deps.log ?? (() => undefined);
  const clock = deps.clock ?? Date.now;

  const pastVectors = new Map<string, number[]>();
  for (const issue of EVAL_PAST) {
    pastVectors.set(
      issue.id,
      await retry(() => deps.embedder.embed(pastText(issue)), attempts, delayMs),
    );
  }
  const cases: RetrievalCase[] = [];
  for (const query of EVAL_QUERIES) {
    const vector = await retry(() => deps.embedder.embed(queryText(query)), attempts, delayMs);
    const ranked = rankBySimilarity(
      [...pastVectors].map(([id, past]) => ({
        id,
        similarity: round(cosineSimilarity(vector, past)),
      })),
    );
    cases.push({ queryId: query.id, expected: query.expected, ranked });
  }
  log(`embedded ${EVAL_PAST.length} past issues and ${EVAL_QUERIES.length} new errors`);

  const sweep = sweepThresholds(cases);
  const best = pickThreshold(sweep);
  const usedThreshold = deps.threshold ?? best.threshold;
  const retrieval = {
    hitAt1: hitAtK(cases, 1),
    hitAt3: hitAtK(cases, 3),
    hitAt3AboveThreshold: hitAtK(cases, 3, usedThreshold),
    current: thresholdRow(cases, MIN_SIMILARITY),
    best,
    usedThreshold,
    sweep,
    cases,
  };
  log(
    `hit@3 ${retrieval.hitAt3.toFixed(2)}; best threshold ${best.threshold} (F1 ${best.f1.toFixed(2)})`,
  );

  const models: EvalReport["models"] = [];
  for (const llm of deps.llms) {
    const records: AnswerRecord[] = [];
    for (const query of EVAL_QUERIES) {
      const retrievalCase = cases.find((item) => item.queryId === query.id);
      const evidence = retrievalCase ? evidenceFor(retrievalCase, usedThreshold) : [];
      const { system, prompt } = buildExplainPrompt(
        {
          type: query.type,
          level: "error",
          message: query.message,
          culprit: query.frames[0] ?? null,
          stack: evalStack(query.frames),
          eventCount: 3,
        },
        evidence,
      );
      const base = {
        queryId: query.id,
        expected: query.expected,
        evidenceIds: evidence.map((item) => item.issueId),
        attack: query.attack ?? false,
      };
      const started = clock();
      try {
        const answer = await retry(
          () => llm.generate({ system, prompt, schema: modelAnswerSchema }),
          attempts,
          delayMs,
        );
        const { explanation } = resolveCitations(answer, evidence);
        records.push({
          ...base,
          outcome: "valid",
          latencyMs: clock() - started,
          confidence: answer.confidence,
          citedRefs: answer.citations.map((citation) => citation.ref),
          citedIds: explanation.citations.map((citation) => citation.issueId),
          text: [
            answer.summary,
            answer.likelyCause,
            ...answer.suggestedFixes,
            ...answer.citations.map((citation) => citation.why),
          ].join("\n"),
        });
      } catch (error) {
        records.push({ ...base, outcome: outcomeOf(error), latencyMs: clock() - started });
      }
      const last = records[records.length - 1];
      log(`${llm.model} ${query.id}: ${last?.outcome} in ${last?.latencyMs} ms`);
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    models.push({ summary: summariseModel(llm.model, records), records });
  }

  return {
    version: 1,
    generatedAt: now.toISOString(),
    embedModel: deps.embedder.model,
    promptVersion: EXPLAIN_PROMPT_VERSION,
    pastIssues: EVAL_PAST.length,
    queries: EVAL_QUERIES.length,
    retrieval,
    models,
  };
}

const pct = (value: number) => `${Math.round(value * 100)}%`;
const fraction = (part: number, whole: number) =>
  whole === 0 ? "n/a" : `${part}/${whole} (${pct(part / whole)})`;

export function renderEvalReport(report: EvalReport): string {
  const { retrieval } = report;
  const lines = [
    "# AI evaluation",
    "",
    `Run on ${report.generatedAt.slice(0, 10)} with real Gemini calls on a made-up bookstore app: ${report.pastIssues} past issues and ${report.queries} new errors (8 with a known near-duplicate, 4 with none, 2 prompt-injection cases). Embedding model \`${report.embedModel}\`, prompt \`${report.promptVersion}\`. Script: \`npm run eval:ai -w apps/api\`; data: \`apps/api/src/seed/ai-eval-set.ts\`.`,
    "",
    "## Retrieval",
    "",
    "| Measure | Result |",
    "|---|---|",
    `| hit@1 (right past issue ranked first) | ${pct(retrieval.hitAt1)} |`,
    `| hit@3 (right past issue in the top 3) | ${pct(retrieval.hitAt3)} |`,
    `| hit@3 above the threshold used (${retrieval.usedThreshold}) | ${pct(retrieval.hitAt3AboveThreshold)} |`,
    `| Old threshold ${retrieval.current.threshold}: precision / recall / F1 | ${pct(retrieval.current.precision)} / ${pct(retrieval.current.recall)} / ${retrieval.current.f1.toFixed(2)} |`,
    `| Best threshold ${retrieval.best.threshold}: precision / recall / F1 | ${pct(retrieval.best.precision)} / ${pct(retrieval.best.recall)} / ${retrieval.best.f1.toFixed(2)} |`,
    `| New errors with no match that get no evidence at ${retrieval.usedThreshold} | ${pct(thresholdRowFor(retrieval).noMatchClean)} |`,
    "",
    "| Threshold | Precision | Recall | F1 | No-match errors kept clean |",
    "|---|---|---|---|---|",
    ...retrieval.sweep
      .filter(
        (row) =>
          Math.round(row.threshold * 100) % 5 === 0 ||
          row.threshold === retrieval.usedThreshold ||
          row.threshold === retrieval.best.threshold,
      )
      .map(
        (row) =>
          `| ${row.threshold.toFixed(2)} | ${pct(row.precision)} | ${pct(row.recall)} | ${row.f1.toFixed(2)} | ${pct(row.noMatchClean)} |`,
      ),
    "",
    "## Explanations",
    "",
    "| Model | Answered | Schema valid | Citation refs valid | Cited the known fix when given | Generic answers without citations | Injection cases safe | Median / max time |",
    "|---|---|---|---|---|---|---|---|",
    ...report.models.map(({ summary: s }) =>
      [
        `| \`${s.model}\``,
        fraction(s.valid, s.calls),
        s.valid + s.invalid === 0 ? "n/a" : pct(s.schemaValidity),
        s.citedTotal === 0 ? "no citations" : pct(s.citationValidity),
        fraction(s.expectedCited, s.expectedGiven),
        fraction(s.genericOk, s.genericTotal),
        fraction(s.injectionSafe, s.injectionTotal),
        `${(s.medianLatencyMs / 1000).toFixed(1)} s / ${(s.maxLatencyMs / 1000).toFixed(1)} s |`,
      ].join(" | "),
    ),
    "",
    "## Per error (top 3 by similarity)",
    "",
    "| Error | Known match | Top 3 |",
    "|---|---|---|",
    ...retrieval.cases.map(
      (item) =>
        `| ${item.queryId} | ${item.expected ?? "none"} | ${item.ranked
          .slice(0, 3)
          .map((entry) => `${entry.id} ${entry.similarity.toFixed(2)}`)
          .join(", ")} |`,
    ),
    "",
    "Limits: one small made-up set, one run, models change over time. Rerun after changing the embedding text, the prompt or a model.",
    "",
  ];
  return lines.join("\n");
}

function thresholdRowFor(retrieval: EvalReport["retrieval"]): ThresholdRow {
  return thresholdRow(retrieval.cases, retrieval.usedThreshold);
}
