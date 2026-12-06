import { fingerprint, redactEvent } from "@tracepilot/pipeline";
import { describe, expect, it } from "vitest";
import { generateEvents, SCENARIOS, withDuplicates } from "./generate-events.js";

const PROJECT = "00000000-0000-4000-8000-000000000001";
const now = new Date("2026-12-05T12:00:00Z");

describe("generateEvents", () => {
  it("gives the same events for the same seed", () => {
    expect(generateEvents({ count: 50, seed: 1, now })).toEqual(
      generateEvents({ count: 50, seed: 1, now }),
    );
  });

  it("gives different events for a different seed", () => {
    const a = generateEvents({ count: 50, seed: 1, now }).map(({ event }) => event.eventId);
    const b = generateEvents({ count: 50, seed: 2, now }).map(({ event }) => event.eventId);
    expect(a).not.toEqual(b);
  });

  it("uses unique event ids and timestamps inside the window", () => {
    const events = generateEvents({ count: 2000, now, spreadHours: 24 });
    expect(new Set(events.map(({ event }) => event.eventId)).size).toBe(2000);
    for (const { event } of events) {
      const age = now.getTime() - new Date(event.timestamp).getTime();
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(24 * 60 * 60 * 1000);
    }
  });

  it("makes exactly one fingerprint per scenario", () => {
    const prints = new Map<string, Set<string>>();
    for (const { scenario, event } of generateEvents({ count: 3000, now })) {
      const set = prints.get(scenario) ?? new Set<string>();
      set.add(fingerprint(PROJECT, redactEvent(event)));
      prints.set(scenario, set);
    }
    expect([...prints.keys()].sort()).toEqual(SCENARIOS.map((s) => s.name).sort());
    for (const set of prints.values()) expect(set.size).toBe(1);
    const all = new Set([...prints.values()].flatMap((set) => [...set]));
    expect(all.size).toBe(SCENARIOS.length);
  });
});

describe("withDuplicates", () => {
  it("adds roughly the asked share of copies", () => {
    const items = Array.from({ length: 10_000 }, (_, i) => i);
    const result = withDuplicates(items, 0.2);
    expect(result.length - items.length).toBeGreaterThan(1800);
    expect(result.length - items.length).toBeLessThan(2200);
    expect(new Set(result).size).toBe(items.length);
  });
});
