import { parseArgs } from "node:util";
import { createProviders } from "@tracepilot/ai";
import { z } from "zod";
import { testerAiSwitch } from "../ai/ai-runtime.js";
import { reembedIssues } from "../ai/reembed.js";
import { loadEnv } from "../config/env.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    limit: { type: "string", default: "200" },
    "delay-ms": { type: "string", default: "1000" },
  },
});

const options = z
  .object({
    project: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(5000),
    "delay-ms": z.coerce.number().int().min(0).max(60_000),
  })
  .parse(values);

const env = loadEnv(process.env);
const providers = createProviders({
  provider: env.AI_PROVIDER,
  embedModel: env.AI_EMBED_MODEL,
  llmModel: env.AI_LLM_MODEL,
  geminiApiKey: env.GEMINI_API_KEY,
});

if (!providers) {
  console.error("AI_PROVIDER is off. Set AI_PROVIDER=gemini (or fake) first.");
  process.exitCode = 1;
} else {
  await withDatabase(async (db) => {
    console.log(`Embedding with ${providers.embedder.name} / ${providers.embedder.model}`);
    const report = await reembedIssues(
      {
        db,
        embedder: providers.embedder,
        testerAiOn: testerAiSwitch(db, env.TESTER_AI_ENABLED),
      },
      { projectId: options.project, limit: options.limit, delayMs: options["delay-ms"] },
    );
    console.log(JSON.stringify(report));
  });
}
