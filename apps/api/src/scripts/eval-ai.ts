import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createProviders, type LlmProvider } from "@tracepilot/ai";
import { z } from "zod";
import { renderEvalReport, runEvaluation } from "../ai/ai-eval.js";
import { loadEnv } from "../config/env.js";
import { EVAL_JSON, EVAL_MARKDOWN } from "./eval-files.js";

const { values } = parseArgs({
  options: {
    "delay-ms": { type: "string", default: "4000" },
    "llm-model": { type: "string", multiple: true },
    threshold: { type: "string" },
    attempts: { type: "string", default: "2" },
  },
});
const options = z
  .object({
    "delay-ms": z.coerce.number().int().min(0).max(60_000),
    "llm-model": z
      .array(z.string().regex(/^[a-z0-9.-]{3,100}$/))
      .max(4)
      .optional(),
    threshold: z.coerce.number().min(0).max(1).optional(),
    attempts: z.coerce.number().int().min(1).max(5),
  })
  .parse(values);

const env = loadEnv(process.env);
if (!env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is not set in .env. The evaluation uses real Gemini calls.");
  process.exitCode = 1;
} else {
  const models = options["llm-model"] ?? [env.AI_LLM_MODEL];
  const llms: LlmProvider[] = [];
  let embedder;
  for (const model of models) {
    const providers = createProviders({
      provider: "gemini",
      embedModel: env.AI_EMBED_MODEL,
      llmModel: model,
      geminiApiKey: env.GEMINI_API_KEY,
    });
    if (!providers) continue;
    embedder ??= providers.embedder;
    llms.push(providers.llm);
  }
  if (embedder) {
    const report = await runEvaluation({
      embedder,
      llms,
      delayMs: options["delay-ms"],
      attempts: options.attempts,
      threshold: options.threshold,
      log: (line) => console.log(line),
    });
    await writeFile(EVAL_JSON, `${JSON.stringify(report, null, 1)}\n`, "utf8");
    await writeFile(EVAL_MARKDOWN, renderEvalReport(report), "utf8");
    console.log("Saved apps/api/data/ai-eval.json and docs/ai-evaluation.md");
  }
}
