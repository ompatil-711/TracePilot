import { applyDemoAiFile } from "../demo/demo-ai.js";
import { ensureDemoProject } from "../demo/demo-project.js";
import { resetDemo } from "../demo/demo-reset.js";
import { withDatabase } from "./run.js";

await withDatabase(async (db) => {
  const project = await ensureDemoProject(db);
  const result = await resetDemo(db, project.id);
  const ai = await applyDemoAiFile(db, project.id);
  console.log(
    `Demo reset: ${result.issues} issues, ${result.events} events, ${ai.explanations} saved AI answers.`,
  );
});
