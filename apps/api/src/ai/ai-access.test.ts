import { describe, expect, it } from "vitest";
import { aiStatus, assertAiAvailable, type AiUser } from "./ai-access.js";

const tester = (aiAllowed: boolean, consent: boolean): AiUser => ({
  role: "tester",
  aiAllowed,
  aiConsentAt: consent ? new Date() : null,
});

describe("aiStatus", () => {
  it.each([
    ["owner always", { role: "owner", aiAllowed: false, aiConsentAt: null }, false, "available"],
    ["switch off beats everything", tester(true, true), false, "switched_off"],
    ["not allowed on the invite", tester(false, true), true, "not_allowed"],
    ["allowed but no consent yet", tester(true, false), true, "needs_consent"],
    ["allowed and consented", tester(true, true), true, "available"],
  ] as const)("%s", (_name, user, switchOn, expected) => {
    expect(aiStatus(user, switchOn)).toBe(expected);
  });
});

describe("assertAiAvailable", () => {
  it("passes only when AI is available, with a clear code otherwise", () => {
    expect(() => assertAiAvailable(tester(true, true), true)).not.toThrow();
    expect(() => assertAiAvailable(tester(false, false), true)).toThrow(
      expect.objectContaining({ status: 403, code: "AI_NOT_ALLOWED" }),
    );
    expect(() => assertAiAvailable(tester(true, false), true)).toThrow(
      expect.objectContaining({ code: "AI_CONSENT_REQUIRED" }),
    );
    expect(() => assertAiAvailable(tester(true, true), false)).toThrow(
      expect.objectContaining({ code: "AI_SWITCHED_OFF" }),
    );
  });
});
