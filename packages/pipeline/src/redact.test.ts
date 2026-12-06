import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { passesLuhn, REDACTED, redactEvent, redactString, redactValue } from "./redact.js";
import { makeEvent } from "./test-events.js";

const fake = (...parts: string[]) => parts.join("");

describe("redactString removes", () => {
  it.each([
    ["email", "user om.patil+test@example.co.in failed", "user [REDACTED] failed"],
    [
      "JWT",
      `token ${fake("eyJ", "hbGciOiJIUzI1NiJ9")}.${fake("eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0")}.${fake("dozjgNry", "P4J3jVmNHl0w5N")}`,
      "token [REDACTED]",
    ],
    ["bearer token", "Authorization: Bearer abc123.def456-ghi", "Authorization: [REDACTED]"],
    [
      "basic auth",
      fake("Authorization: Basic ", "dXNlcjpwYXNzd29yZA=="),
      "Authorization: [REDACTED]",
    ],
    [
      "TracePilot key",
      fake("key=tp_", "live_", "q3JxV9a8bC7dE6fG5hI4jK3lM2nO1pQ0"),
      "key=[REDACTED]",
    ],
    [
      "Stripe-like key",
      fake("sk_", "live_", "51HabcdefghijKLMNOP rejected"),
      "[REDACTED] rejected",
    ],
    ["OpenAI-like key", fake("using sk-", "proj-abcdefghijklmnopqrstuvwx"), "using [REDACTED]"],
    ["GitHub token", fake("gh", "p_abcdefghijklmnopqrstuvwxyz0123456789"), REDACTED],
    ["AWS access key", fake("AKIA", "IOSFODNN7EXAMPLE leaked"), "[REDACTED] leaked"],
    ["Google API key", fake("AIza", "SyA-abcdefghijklmnopqrstuvwxyz01234"), REDACTED],
    ["Slack token", fake("xox", "b-1234567890-abcdefghij"), REDACTED],
    ["international phone", "call +91 98765 43210 now", "call [REDACTED] now"],
    ["Indian mobile", "otp sent to 9876543210", "otp sent to [REDACTED]"],
    ["card number with spaces", "card 4111 1111 1111 1111 declined", "card [REDACTED] declined"],
    ["card number plain", "card 5500005555555559", "card [REDACTED]"],
    [
      "password in text",
      "login failed password=hunter2 for user",
      "login failed password=[REDACTED] for user",
    ],
    ["api_key in query", "GET /x?api_key=abc123&page=2", "GET /x?api_key=[REDACTED]&page=2"],
  ])("%s", (_name, input, expected) => {
    expect(redactString(input)).toBe(expected);
  });
});

describe("redactString keeps", () => {
  it.each([
    ["line numbers", "at onMessage (socket.ts:42:17)"],
    ["timestamps", "failed at 2026-12-05 10:31:11"],
    ["order ids that fail Luhn", "order 1234567890123 not found"],
    ["short numbers", "retry 3 of 5 after 5000ms"],
    ["normal words", "Cannot read properties of undefined (reading 'id')"],
    ["HTTP status", "Request failed with status code 502"],
  ])("%s", (_name, input) => {
    expect(redactString(input)).toBe(input);
  });
});

describe("redactString and ids", () => {
  it("never touches UUIDs, even when their digits pass Luhn", () => {
    expect(redactString("payment 1234567a-0123-4567-8901-234567890128 failed")).toBe(
      "payment 1234567a-0123-4567-8901-234567890128 failed",
    );
    for (let i = 0; i < 2000; i++) {
      const id = randomUUID();
      expect(redactString(`order ${id}`)).toBe(`order ${id}`);
    }
  });

  it("still catches card numbers with dashes", () => {
    expect(redactString("card 4111-1111-1111-1111 declined")).toBe("card [REDACTED] declined");
  });
});

describe("redactValue", () => {
  it("hides values of secret-looking keys at any depth", () => {
    const result = redactValue({
      user: { email: "a@b.co", password: "x", apiKey: "y" },
      headers: { Authorization: "Bearer zzz", cookie: "sid=1", "x-request-id": "abc" },
      items: [{ token: "t" }, "plain"],
      count: 3,
    });
    expect(result).toEqual({
      user: { email: REDACTED, password: REDACTED, apiKey: REDACTED },
      headers: { Authorization: REDACTED, cookie: REDACTED, "x-request-id": "abc" },
      items: [{ token: REDACTED }, "plain"],
      count: 3,
    });
  });

  it("stops at a safe depth", () => {
    let deep: Record<string, unknown> = { value: "bottom" };
    for (let i = 0; i < 20; i++) deep = { next: deep };
    expect(JSON.stringify(redactValue(deep))).toContain("[TRUNCATED]");
  });
});

describe("redactEvent", () => {
  it("cleans message, stack, context and tags", () => {
    const event = makeEvent({
      message: "No user for om@example.com",
      stack: [{ file: "/home/om@example.com/app/src/a.ts", function: "find" }],
      context: { route: "/login", body: { password: "pw" } },
      tags: { session_id: "s1", region: "ap-south" },
    });
    const clean = redactEvent(event);
    expect(clean.message).toBe("No user for [REDACTED]");
    expect(clean.stack[0]?.file).not.toContain("om@example.com");
    expect(clean.context).toEqual({ route: "/login", body: { password: REDACTED } });
    expect(clean.tags).toEqual({ session_id: REDACTED, region: "ap-south" });
  });

  it("is safe to run twice", () => {
    const event = makeEvent({
      message: `token ${fake("eyJ", "hbGciOiJIUzI1NiJ9")}.${fake("eyJ", "zdWIiOiIxIn0")}.abcdefghij`,
    });
    const once = redactEvent(event);
    expect(redactEvent(once)).toEqual(once);
  });
});

describe("passesLuhn", () => {
  it("knows real test card numbers from random digits", () => {
    expect(passesLuhn("4111111111111111")).toBe(true);
    expect(passesLuhn("4111111111111112")).toBe(false);
  });
});
