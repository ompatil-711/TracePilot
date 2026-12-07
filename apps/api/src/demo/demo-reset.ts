import type { TraceEvent } from "@tracepilot/shared";
import { TracePilotClient } from "tracepilot-node";
import { LessThan, type DataSource } from "typeorm";
import { DemoSession } from "../db/entities/demo-session.js";
import { Issue } from "../db/entities/issue.js";
import { processEvent } from "../worker/process-event.js";
import { findScenario, type ScenarioId } from "./scenarios.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

interface SeedPlan {
  scenario: ScenarioId;
  count: number;
  fromDaysAgo: number;
  toDaysAgo: number;
  resolvedDaysAgo?: number;
}

export const SEED_PLAN: readonly SeedPlan[] = [
  { scenario: "break-checkout", count: 40, fromDaysAgo: 7, toDaysAgo: 0.1 },
  { scenario: "different-bug", count: 12, fromDaysAgo: 5, toDaysAgo: 0.5 },
  { scenario: "fake-password", count: 6, fromDaysAgo: 6, toDaysAgo: 3, resolvedDaysAgo: 2 },
];

export interface ResetResult {
  issues: number;
  events: number;
}

function seedClient(collected: TraceEvent[], timestamp: () => string): TracePilotClient {
  return new TracePilotClient({
    apiKey: "seed",
    endpoint: "http://seed.invalid",
    service: "sample-shop",
    environment: "demo",
    release: "1.4.2",
    maxBufferSize: 1000,
    flushIntervalMs: 60_000,
    beforeSend: (event) => {
      collected.push({ ...event, timestamp: timestamp() });
      return null;
    },
  });
}

export async function resetDemo(
  db: DataSource,
  projectId: string,
  now = new Date(),
): Promise<ResetResult> {
  await db.getRepository(Issue).delete({ projectId });
  await db.getRepository(DemoSession).delete({ expiresAt: LessThan(now) });

  let events = 0;
  for (const plan of SEED_PLAN) {
    const scenario = findScenario(plan.scenario);
    if (!scenario) continue;
    const collected: TraceEvent[] = [];
    const span = (plan.fromDaysAgo - plan.toDaysAgo) * DAY;
    let index = 0;
    const timestampFor = () => {
      const step = plan.count > 1 ? span / (plan.count - 1) : 0;
      const at = now.getTime() - plan.fromDaysAgo * DAY + step * index;
      index++;
      return new Date(at).toISOString();
    };
    const client = seedClient(collected, timestampFor);
    for (let i = 0; i < plan.count; i++) scenario.run(client, 1);
    await client.close(0);

    let issueId: string | undefined;
    for (const event of collected) {
      const result = await processEvent(db, { projectId, receivedAt: event.timestamp, event });
      issueId = result.issueId;
      events += result.inserted ? 1 : 0;
    }
    if (issueId && plan.resolvedDaysAgo !== undefined) {
      await db
        .getRepository(Issue)
        .update(
          { id: issueId },
          { status: "resolved", resolvedAt: new Date(now.getTime() - plan.resolvedDaysAgo * DAY) },
        );
    }
  }

  const issues = await db.getRepository(Issue).countBy({ projectId });
  return { issues, events };
}
