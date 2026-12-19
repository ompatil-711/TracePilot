import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createProviders } from "@tracepilot/ai";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { applyDemoAi, DEMO_AI_FILE, generateDemoAi } from "../demo/demo-ai.js";
import { ensureDemoProject } from "../demo/demo-project.js";
import { resetDemo } from "../demo/demo-reset.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: {
    "delay-ms": { type: "string", default: "4000" },
    "llm-model": { type: "string" },
  },
});
const options = z
  .object({
    "delay-ms": z.coerce.number().int().min(0).max(60_000),
    "llm-model": z
      .string()
      .regex(/^[a-z0-9.-]{3,100}$/)
      .optional(),
  })
  .parse(values);

const env = loadEnv(process.env);
if (!env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is not set in .env. The demo results are made with Gemini.");
  process.exitCode = 1;
} else {
  const providers = createProviders({
    provider: "gemini",
    embedModel: env.AI_EMBED_MODEL,
    llmModel: options["llm-model"] ?? env.AI_LLM_MODEL,
    geminiApiKey: env.GEMINI_API_KEY,
  });
  if (providers) {
    await withDatabase(async (db) => {
      const project = await ensureDemoProject(db);
      const seeded = await resetDemo(db, project.id);
      console.log(`Demo reset locally: ${seeded.issues} issues (made-up data only).`);
      const file = await generateDemoAi(
        { ...providers, db, delayMs: options["delay-ms"], log: (line) => console.log(line) },
        project.id,
      );
      await writeFile(DEMO_AI_FILE, `${JSON.stringify(file)}\n`, "utf8");
      const applied = await applyDemoAi(db, project.id, file);
      console.log(
        `Saved ${Object.keys(file.issues).length} demo results with ${file.embedModel} and ${file.llmModel}; applied ${applied.explanations} explanations locally.`,
      );
    });
  }
}
