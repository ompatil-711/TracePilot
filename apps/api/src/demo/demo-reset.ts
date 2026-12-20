import type { TraceEvent } from "@tracepilot/shared";
import { TracePilotClient } from "tracepilot-node";
import { LessThan, type DataSource } from "typeorm";
import { DemoSession } from "../db/entities/demo-session.js";
import { IssueNote } from "../db/entities/issue-note.js";
import { Issue } from "../db/entities/issue.js";
import { processEvent } from "../worker/process-event.js";
import { findScenario, type ScenarioId } from "./scenarios.js";
import { INCIDENTS, type Incident, type IncidentId } from "./shop-incidents.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const OLD_RELEASE = "1.4.1";
export const CURRENT_RELEASE = "1.4.2";
export const RELEASE_DAYS_AGO = 8;

export interface SeedPlan {
  source: ScenarioId | IncidentId;
  count: number;
  fromDaysAgo: number;
  toDaysAgo: number;
  resolvedDaysAgo?: number;
  ignored?: boolean;
  note?: string;
}

export const SEED_PLAN: readonly SeedPlan[] = [
  { source: "break-checkout", count: 40, fromDaysAgo: 7, toDaysAgo: 0.1 },
  { source: "different-bug", count: 12, fromDaysAgo: 5, toDaysAgo: 0.5 },
  {
    source: "fake-password",
    count: 6,
    fromDaysAgo: 6,
    toDaysAgo: 3,
    resolvedDaysAgo: 2,
    note: "Login errors no longer copy the request body into the message.",
  },
  {
    source: "cartPreview",
    count: 15,
    fromDaysAgo: 13,
    toDaysAgo: 8.5,
    resolvedDaysAgo: 8,
    note: "Fixed in 1.4.2: the cart page price preview crashed for carts without a coupon, because cart.coupon is undefined then. previewTotal now uses cart.coupon?.percent ?? 0, so no coupon means no discount.",
  },
  { source: "cartQuantity", count: 9, fromDaysAgo: 10, toDaysAgo: 1 },
  {
    source: "webhookParse",
    count: 5,
    fromDaysAgo: 12,
    toDaysAgo: 8.5,
    resolvedDaysAgo: 8,
    note: "Fixed in 1.4.2: the webhook body is read in full before it is parsed.",
  },
  { source: "stock", count: 14, fromDaysAgo: 9, toDaysAgo: 0.3 },
  { source: "shipping", count: 22, fromDaysAgo: 4, toDaysAgo: 0.2 },
  { source: "address", count: 7, fromDaysAgo: 13, toDaysAgo: 2 },
  { source: "receipt", count: 18, fromDaysAgo: 14, toDaysAgo: 0.5 },
  { source: "imageResize", count: 4, fromDaysAgo: 11, toDaysAgo: 6, ignored: true },
  { source: "tax", count: 3, fromDaysAgo: 3, toDaysAgo: 1 },
  {
    source: "refund",
    count: 2,
    fromDaysAgo: 8,
    toDaysAgo: 5,
    resolvedDaysAgo: 4,
    note: "Refunds are now capped at the amount that was paid.",
  },
  { source: "search", count: 11, fromDaysAgo: 6, toDaysAgo: 0.4 },
  {
    source: "orderLock",
    count: 8,
    fromDaysAgo: 10,
    toDaysAgo: 0.5,
    resolvedDaysAgo: 6,
    note: "Added one retry when the order version changes during a save.",
  },
  { source: "currency", count: 6, fromDaysAgo: 7, toDaysAgo: 2 },
  { source: "salesReport", count: 5, fromDaysAgo: 7, toDaysAgo: 0.5 },
  { source: "coupon", count: 3, fromDaysAgo: 2, toDaysAgo: 0.2 },
  { source: "session", count: 1, fromDaysAgo: 0.05, toDaysAgo: 0.05 },
];

export interface ResetResult {
  issues: number;
  events: number;
}

function captureFor(source: SeedPlan["source"]): Incident {
  if (source in INCIDENTS) return INCIDENTS[source as IncidentId];
  const scenario = findScenario(source);
  if (!scenario) throw new Error(`Unknown seed source ${source}`);
  return (client) => {
    scenario.run(client, 1);
  };
}

export function isShopFrame(frame: { file: string; inApp?: boolean }): boolean {
  if (frame.inApp === false) return true;
  return /[\\/]demo[\\/]/.test(frame.file) && !/[\\/]demo-reset\.[jt]s$/.test(frame.file);
}

export function releaseAt(at: Date, now: Date): string {
  return at.getTime() < now.getTime() - RELEASE_DAYS_AGO * DAY ? OLD_RELEASE : CURRENT_RELEASE;
}

function seedClient(collected: TraceEvent[], timestamp: () => Date, now: Date): TracePilotClient {
  return new TracePilotClient({
    apiKey: "seed",
    endpoint: "http://seed.invalid",
    service: "sample-shop",
    environment: "demo",
    release: CURRENT_RELEASE,
    maxBufferSize: 1000,
    flushIntervalMs: 60_000,
    beforeSend: (event) => {
      const at = timestamp();
      collected.push({
        ...event,
        stack: event.stack.filter(isShopFrame),
        timestamp: at.toISOString(),
        release: releaseAt(at, now),
      });
      return null;
    },
  });
}

export async function collectEvents(plan: SeedPlan, now: Date): Promise<TraceEvent[]> {
  const collected: TraceEvent[] = [];
  const span = (plan.fromDaysAgo - plan.toDaysAgo) * DAY;
  const step = plan.count > 1 ? span / (plan.count - 1) : 0;
  let index = 0;
  const timestampFor = () => new Date(now.getTime() - plan.fromDaysAgo * DAY + step * index++);
  const client = seedClient(collected, timestampFor, now);
  const capture = captureFor(plan.source);
  for (let i = 0; i < plan.count; i++) capture(client, i);
  await client.close(0);
  return collected;
}

export async function resetDemo(
  db: DataSource,
  projectId: string,
  now = new Date(),
): Promise<ResetResult> {
  const issuesRepo = db.getRepository(Issue);
  await issuesRepo.delete({ projectId });
  await db.getRepository(DemoSession).delete({ expiresAt: LessThan(now) });

  let events = 0;
  for (const plan of SEED_PLAN) {
    const resolveAt =
      plan.resolvedDaysAgo === undefined
        ? undefined
        : new Date(now.getTime() - plan.resolvedDaysAgo * DAY);
    const resolve = async (id: string, at: Date) => {
      await issuesRepo.update(
        { id },
        { status: "resolved", resolvedAt: at, resolutionNote: plan.note ?? null },
      );
      if (plan.note) {
        await db.getRepository(IssueNote).insert({
          projectId,
          issueId: id,
          userId: null,
          author: "member",
          kind: "resolution",
          body: plan.note,
          createdAt: at,
        });
      }
    };

    let issueId: string | undefined;
    let resolved = false;
    for (const event of await collectEvents(plan, now)) {
      if (resolveAt && issueId && !resolved && new Date(event.timestamp) > resolveAt) {
        await resolve(issueId, resolveAt);
        resolved = true;
      }
      const result = await processEvent(db, { projectId, receivedAt: event.timestamp, event });
      issueId = result.issueId;
      events += result.inserted ? 1 : 0;
    }
    if (!issueId) continue;
    if (resolveAt && !resolved) await resolve(issueId, resolveAt);
    if (plan.ignored) await issuesRepo.update({ id: issueId }, { status: "ignored" });
  }

  const issues = await issuesRepo.countBy({ projectId });
  return { issues, events };
}
