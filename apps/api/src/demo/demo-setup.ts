import { TracePilotClient } from "tracepilot-node";
import type { DataSource } from "typeorm";
import { Issue } from "../db/entities/issue.js";
import { applyDemoAiFile } from "./demo-ai.js";
import type { DemoRuntime } from "./demo-routes.js";
import { ensureDemoProject, rotateDemoKey } from "./demo-project.js";
import { resetDemo } from "./demo-reset.js";

export async function prepareDemo(db: DataSource, ingestUrl: string): Promise<DemoRuntime> {
  const project = await ensureDemoProject(db);
  const apiKey = await rotateDemoKey(db, project.id);
  if ((await db.getRepository(Issue).countBy({ projectId: project.id })) === 0) {
    await resetDemo(db, project.id);
  }
  await applyDemoAiFile(db, project.id);
  const client = new TracePilotClient({
    apiKey,
    endpoint: ingestUrl,
    service: "sample-shop",
    environment: "demo",
    release: "1.4.2",
    batchSize: 50,
    flushIntervalMs: 500,
  });
  return { projectId: project.id, client };
}
