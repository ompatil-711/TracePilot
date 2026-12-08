import { describe, expect, it } from "vitest";
import { ApiError, NETWORK_ERROR } from "../lib/api";
import type { Issue } from "../lib/endpoints";
import { changeOf, demoProblem, takeBaseline, timeAgo } from "./demo-logic";

function issue(id: string, eventCount: number): Issue {
  return {
    id,
    title: "TypeError: boom",
    type: "TypeError",
    culprit: null,
    level: "error",
    status: "open",
    eventCount,
    firstSeen: "2026-12-08T10:00:00.000Z",
    lastSeen: "2026-12-08T10:00:00.000Z",
    resolvedAt: null,
    reopenedCount: 0,
  };
}

describe("demoProblem", () => {
  it.each([
    ["DEMO_SESSION_REQUIRED", 401, "no-session"],
    ["DEMO_OFF", 503, "off"],
    ["DEMO_NOT_READY", 503, "not-ready"],
    ["RATE_LIMITED", 429, "rate-limited"],
    ["DEMO_DAILY_LIMIT", 429, "daily-limit"],
    [NETWORK_ERROR, 0, "network"],
  ])("maps %s to %s", (code, status, kind) => {
    expect(demoProblem(new ApiError(status, code, "server text")).kind).toBe(kind);
  });

  it("keeps the server message for unknown codes", () => {
    expect(demoProblem(new ApiError(500, "INTERNAL", "Request failed"))).toEqual({
      kind: "unknown",
      message: "Request failed",
    });
  });

  it("gives a plain message for non-API errors", () => {
    expect(demoProblem(new Error("x")).kind).toBe("unknown");
  });
});

describe("changeOf", () => {
  const baseline = takeBaseline([issue("a", 3), issue("b", 1)]);

  it("shows nothing before any run", () => {
    expect(changeOf(null, issue("a", 9))).toBeNull();
  });

  it("marks issues missing from the baseline as new", () => {
    expect(changeOf(baseline, issue("c", 1))).toEqual({ kind: "new" });
  });

  it("shows how much a count rose", () => {
    expect(changeOf(baseline, issue("a", 53))).toEqual({ kind: "more", by: 50 });
  });

  it("ignores unchanged issues", () => {
    expect(changeOf(baseline, issue("b", 1))).toBeNull();
  });

  it("treats no earlier list as an empty baseline", () => {
    expect(changeOf(takeBaseline(undefined), issue("a", 1))).toEqual({ kind: "new" });
  });
});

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
