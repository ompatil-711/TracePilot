import { fingerprint, isInAppFrame, redactEvent } from "@tracepilot/pipeline";
import type { TraceEvent } from "@tracepilot/shared";
import { TracePilotClient } from "tracepilot-node";
import { describe, expect, it } from "vitest";
import {
  collectEvents,
  CURRENT_RELEASE,
  OLD_RELEASE,
  releaseAt,
  RELEASE_DAYS_AGO,
  SEED_PLAN,
} from "./demo-reset.js";
import { SCENARIOS } from "./scenarios.js";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-06T12:00:00Z");

describe("demo seed plan", () => {
  it("has 15 to 20 issues over at most 14 days", () => {
    expect(SEED_PLAN.length).toBeGreaterThanOrEqual(15);
    expect(SEED_PLAN.length).toBeLessThanOrEqual(20);
    expect(Math.max(...SEED_PLAN.map((plan) => plan.fromDaysAgo))).toBeLessThanOrEqual(14);
  });

  it("gives every plan exactly one issue and no two plans the same issue", async () => {
    const prints = new Set<string>();
    for (const plan of SEED_PLAN) {
      const events = await collectEvents(plan, now);
      expect(events, plan.source).toHaveLength(plan.count);
      const own = new Set(events.map((event) => fingerprint("demo", event)));
      expect(own.size, plan.source).toBe(1);
      prints.add([...own][0] ?? "");
    }
    expect(prints.size).toBe(SEED_PLAN.length);
  });

  it("keeps only the shop's own frames, so the reset machinery never shows in a demo stack", async () => {
    for (const plan of SEED_PLAN) {
      const [event] = await collectEvents({ ...plan, count: 1 }, now);
      const inApp = (event?.stack ?? []).filter(isInAppFrame);
      for (const frame of inApp) {
        expect(frame.file, plan.source).toMatch(/[\\/]demo[\\/]/);
        expect(frame.file, plan.source).not.toMatch(/demo-reset/);
      }
    }
  });

  it("groups a visitor's live test error into the seeded issue of the same scenario", async () => {
    for (const scenario of SCENARIOS) {
      const plan = SEED_PLAN.find((item) => item.source === scenario.id);
      if (!plan) continue;
      const live: TraceEvent[] = [];
      const client = new TracePilotClient({
        apiKey: "live",
        endpoint: "http://live.invalid",
        beforeSend: (event) => {
          live.push(event);
          return null;
        },
      });
      scenario.run(client, 1);
      await client.close(0);
      const [seeded] = await collectEvents({ ...plan, count: 1 }, now);
      expect(live.length, scenario.id).toBeGreaterThan(0);
      expect(fingerprint("demo", redactEvent(live[0]!)), scenario.id).toBe(
        fingerprint("demo", redactEvent(seeded!)),
      );
    }
  });

  it("spreads each plan between its first and last day", async () => {
    for (const plan of SEED_PLAN) {
      const times = (await collectEvents(plan, now)).map((event) => Date.parse(event.timestamp));
      expect(Math.min(...times), plan.source).toBe(now.getTime() - plan.fromDaysAgo * DAY);
      expect(Math.max(...times), plan.source).toBe(now.getTime() - plan.toDaysAgo * DAY);
    }
  });

  it("tags older events with the previous release", () => {
    const old = new Date(now.getTime() - (RELEASE_DAYS_AGO + 1) * DAY);
    const recent = new Date(now.getTime() - DAY);
    expect(releaseAt(old, now)).toBe(OLD_RELEASE);
    expect(releaseAt(recent, now)).toBe(CURRENT_RELEASE);
  });

  it("only resolves after the events it covers have started", () => {
    for (const plan of SEED_PLAN) {
      if (plan.resolvedDaysAgo === undefined) continue;
      expect(plan.resolvedDaysAgo, plan.source).toBeLessThan(plan.fromDaysAgo);
      expect(plan.note, plan.source).toBeTruthy();
    }
  });
});
