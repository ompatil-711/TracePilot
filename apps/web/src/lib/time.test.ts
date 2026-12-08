import { describe, expect, it } from "vitest";
import { timeAgo } from "./time";

describe("timeAgo", () => {
  const now = Date.parse("2026-12-08T12:00:00.000Z");
  it.each([
    ["2026-12-08T11:59:55.000Z", "just now"],
    ["2026-12-08T11:59:30.000Z", "30s ago"],
    ["2026-12-08T11:55:00.000Z", "5 min ago"],
    ["2026-12-08T09:00:00.000Z", "3 h ago"],
    ["2026-12-06T12:00:00.000Z", "2 d ago"],
    ["2026-12-08T12:00:05.000Z", "just now"],
  ])("%s reads as %s", (iso, text) => {
    expect(timeAgo(iso, now)).toBe(text);
  });
});
