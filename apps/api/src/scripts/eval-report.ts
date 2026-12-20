import { readFile, writeFile } from "node:fs/promises";
import { renderEvalReport, type EvalReport } from "../ai/ai-eval.js";
import { EVAL_JSON, EVAL_MARKDOWN } from "./eval-files.js";

const report = JSON.parse(await readFile(EVAL_JSON, "utf8")) as EvalReport;
await writeFile(EVAL_MARKDOWN, renderEvalReport(report), "utf8");
console.log("Rewrote docs/ai-evaluation.md from apps/api/data/ai-eval.json");
