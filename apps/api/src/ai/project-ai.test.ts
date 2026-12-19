import { describe, expect, it } from "vitest";
import { projectAiDecision, type ProjectAiRow } from "./project-ai.js";

const now = new Date("2026-12-19T10:00:00Z");
const tester = (overrides: Partial<ProjectAiRow> = {}): ProjectAiRow => ({
  kind: "tester",
  role: "tester",
  aiAllowed: true,
  aiConsentAt: new Date("2026-12-18T10:00:00Z"),
  expiresAt: new Date("2026-12-20T10:00:00Z"),
  ...overrides,
});

describe("projectAiDecision", () => {
  it("allows the owner's projects and never the demo", () => {
    const base = { role: "owner" as const, aiAllowed: false, aiConsentAt: null, expiresAt: null };
    expect(projectAiDecision({ ...base, kind: "owner" }, false, now)).toBe("available");
    expect(projectAiDecision({ ...base, kind: "demo" }, true, now)).toBe("demo");
    expect(projectAiDecision(undefined, true, now)).toBe("missing");
  });

  it("needs the switch, permission and consent for a tester project", () => {
    expect(projectAiDecision(tester(), true, now)).toBe("available");
    expect(projectAiDecision(tester(), false, now)).toBe("switched_off");
    expect(projectAiDecision(tester({ aiAllowed: false }), true, now)).toBe("not_allowed");
    expect(projectAiDecision(tester({ aiConsentAt: null }), true, now)).toBe("needs_consent");
  });

  it("refuses a tester project whose creator is gone or expired", () => {
    expect(
      projectAiDecision(tester({ role: null, aiAllowed: null, expiresAt: null }), true, now),
    ).toBe("not_allowed");
    expect(projectAiDecision(tester({ expiresAt: now }), true, now)).toBe("not_allowed");
  });
});
