import type { TraceEventInput } from "@tracepilot/shared";
import { describe, expect, it } from "vitest";
import { culprit, issueTitle } from "./describe.js";
import { fingerprint, topInAppFrames } from "./fingerprint.js";
import { APP_STACK, makeEvent } from "./test-events.js";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const OTHER_PROJECT = "22222222-2222-4222-8222-222222222222";
const fp = (overrides: Partial<TraceEventInput> = {}, project = PROJECT) =>
  fingerprint(project, makeEvent(overrides));

const shiftedLines = APP_STACK?.map((frame) => ({ ...frame, line: (frame.line ?? 0) + 100 }));
const otherRoot = APP_STACK?.map((frame) => ({
  ...frame,
  file: frame.file.replace("/app/", "C:\\deploy\\zenchat\\").replace(/\//g, "\\"),
}));
const extraLibraryFrame = [
  { file: "/app/node_modules/express/lib/router.js", function: "handle" },
  ...(APP_STACK ?? []),
];
const deeperFourthFrame = [
  ...(APP_STACK ?? []).slice(0, 2),
  { file: "/app/src/chat/a.ts", function: "a", inApp: true },
  { file: "/app/src/chat/b.ts", function: "b", inApp: true },
];
const deeperOtherFourth = [
  ...(APP_STACK ?? []).slice(0, 2),
  { file: "/app/src/chat/a.ts", function: "a", inApp: true },
  { file: "/app/src/chat/zzz.ts", function: "zzz", inApp: true },
];

const SAME: [string, Partial<TraceEventInput>, Partial<TraceEventInput>][] = [
  ["identical events", {}, {}],
  ["different event ids", {}, { eventId: "7a1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b" }],
  ["different timestamps", {}, { timestamp: "2027-01-01T00:00:00Z" }],
  ["different line numbers", {}, { stack: shiftedLines }],
  ["different deploy folders", {}, { stack: otherRoot }],
  ["extra library frame", {}, { stack: extraLibraryFrame }],
  [
    "different UUIDs in message",
    { message: "Chat 6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b not found" },
    { message: "Chat 0a1b2c3d-4d5e-4f60-8a7b-9c0d1e2f3a4b not found" },
  ],
  ["different numbers", { message: "Order 1001 failed" }, { message: "Order 98765 failed" }],
  ["different emails", { message: "No user a@x.com" }, { message: "No user someone.else@y.org" }],
  ["different quoted ids", { message: "No room 'r_123abc'" }, { message: "No room 'r_999zzz'" }],
  [
    "different timestamps in message",
    { message: "Expired at 2026-12-05T10:00:00Z" },
    { message: "Expired at 2026-12-06T23:59:59Z" },
  ],
  ["different IPs", { message: "connect 10.0.0.1:80" }, { message: "connect 10.0.0.2:8080" }],
  ["different query values", { message: "GET /x?page=1" }, { message: "GET /x?page=99" }],
  ["different service", { service: "api-1" }, { service: "api-2" }],
  ["different environment", { environment: "staging" }, { environment: "production" }],
  ["different release", { release: "1.0.0" }, { release: "1.0.1" }],
  ["different context", { context: { userId: "a" } }, { context: { userId: "b" } }],
  [
    "same custom fingerprint",
    { fingerprint: "db-down", message: "a" },
    { fingerprint: "db-down", message: "b" },
  ],
  [
    "no stack, same route with different ids",
    { stack: [], context: { route: "/api/users/1" } },
    { stack: [], context: { route: "/api/users/2" } },
  ],
  ["only the 4th frame differs", { stack: deeperFourthFrame }, { stack: deeperOtherFourth }],
  ["different level", { level: "error" }, { level: "warning" }],
];

const DIFFERENT: [string, Partial<TraceEventInput>, Partial<TraceEventInput>][] = [
  ["different error type", {}, { type: "RangeError" }],
  [
    "quoted property names",
    { message: "Cannot read properties of undefined (reading 'id')" },
    { message: "Cannot read properties of undefined (reading 'name')" },
  ],
  ["different message text", { message: "Socket closed" }, { message: "Socket timeout" }],
  [
    "different top function",
    {},
    {
      stack: [
        { file: "/app/src/chat/socket.ts", function: "onClose", inApp: true },
        ...(APP_STACK ?? []).slice(1),
      ],
    },
  ],
  [
    "different top file",
    {},
    {
      stack: [
        { file: "/app/src/chat/presence.ts", function: "onMessage", inApp: true },
        ...(APP_STACK ?? []).slice(1),
      ],
    },
  ],
  ["custom fingerprint wins", {}, { fingerprint: "custom-group" }],
  ["different custom fingerprints", { fingerprint: "a" }, { fingerprint: "b" }],
  [
    "no stack, different routes",
    { stack: [], context: { route: "/api/users" } },
    { stack: [], context: { route: "/api/orders" } },
  ],
  ["stack vs no stack", {}, { stack: [] }],
  ["short numbers differ", { message: "Retry 3 failed" }, { message: "Retry 4 failed" }],
];

describe("fingerprint groups these together", () => {
  it.each(SAME)("%s", (_name, a, b) => {
    expect(fp(a)).toBe(fp(b));
  });
});

describe("fingerprint keeps these apart", () => {
  it.each(DIFFERENT)("%s", (_name, a, b) => {
    expect(fp(a)).not.toBe(fp(b));
  });

  it("separates the same error in two projects", () => {
    expect(fp({}, PROJECT)).not.toBe(fp({}, OTHER_PROJECT));
  });
});

describe("fingerprint details", () => {
  it("has at least 30 grouping cases", () => {
    expect(SAME.length + DIFFERENT.length + 1).toBeGreaterThanOrEqual(30);
  });

  it("is a SHA-256 hex string and stable", () => {
    expect(fp()).toMatch(/^[0-9a-f]{64}$/);
    expect(fp()).toBe(fp());
  });

  it("uses file and function of the top three app frames", () => {
    expect(topInAppFrames(makeEvent().stack)).toEqual([
      "src/chat/socket.ts#onMessage",
      "src/chat/router.ts#route",
    ]);
  });
});

describe("issue title and culprit", () => {
  it("builds a short title from type and first line", () => {
    expect(issueTitle(makeEvent({ message: "Boom\nsecond line" }))).toBe("TypeError: Boom");
    expect(issueTitle(makeEvent({ message: "" }))).toBe("TypeError");
    expect(issueTitle(makeEvent({ message: "x".repeat(500) }))).toHaveLength(200);
  });

  it("points at the first app frame", () => {
    expect(culprit(makeEvent())).toBe("onMessage (src/chat/socket.ts)");
    expect(culprit(makeEvent({ stack: [] }))).toBeNull();
  });
});
