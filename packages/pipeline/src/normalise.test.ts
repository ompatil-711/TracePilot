import { describe, expect, it } from "vitest";
import { normaliseFilePath, normaliseMessage, normaliseRoute } from "./normalise.js";

describe("normaliseMessage", () => {
  it.each([
    ["uuid", "User 6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b not found", "User <uuid> not found"],
    ["long number", "Order 123456 not found", "Order <num> not found"],
    ["number with unit", "Timeout after 30000ms", "Timeout after <num>ms"],
    ["email", "No account for om@example.com", "No account for <email>"],
    ["timestamp", "Expired at 2026-12-05T10:00:00.123Z", "Expired at <time>"],
    ["ip and port", "connect ECONNREFUSED 127.0.0.1:5433", "connect ECONNREFUSED <ip>"],
    ["hex address", "Segfault at 0x7ffd5e8c", "Segfault at <hex>"],
    ["long hex id", "Doc 507f1f77bcf86cd799439011 missing", "Doc <hex> missing"],
    ["query values", "GET /api/x?user=42&page=3 failed", "GET /api/x?user=<val>&page=<val> failed"],
    ["quoted id", "Unknown chat 'room_8f3k2x'", "Unknown chat '<id>'"],
    ["quoted number", 'Invalid id "42"', 'Invalid id "<id>"'],
    [
      "keeps quoted names",
      "Cannot read properties of undefined (reading 'id')",
      "Cannot read properties of undefined (reading 'id')",
    ],
    ["prefixed id", "No answer for cart cart_123456", "No answer for cart cart_<num>"],
    ["dashed id", "Order ord-98765 stuck", "Order ord-<num> stuck"],
    ["keeps short suffixes", "Feature v2_123 off", "Feature v2_123 off"],
    ["keeps short numbers", "Retry 3 of 5", "Retry 3 of 5"],
    ["collapses spaces", "  too   many\n spaces ", "too many spaces"],
  ])("%s", (_name, input, expected) => {
    expect(normaliseMessage(input)).toBe(expected);
  });

  it("caps the length", () => {
    expect(normaliseMessage("x".repeat(2000))).toHaveLength(500);
  });
});

describe("normaliseRoute", () => {
  it.each([
    ["/api/users/42/messages", "/api/users/:id/messages"],
    ["/api/chats/6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "/api/chats/:id"],
    ["/api/orders/ord_8f3k2x9z1q?expand=1", "/api/orders/:id"],
    ["/api/health", "/api/health"],
  ])("%s", (input, expected) => {
    expect(normaliseRoute(input)).toBe(expected);
  });
});

describe("normaliseFilePath", () => {
  it.each([
    ["/app/src/chat/socket.ts", "src/chat/socket.ts"],
    ["C:\\Users\\om\\zenchat\\src\\chat\\socket.ts", "src/chat/socket.ts"],
    ["file:///home/om/zenchat/src/chat/socket.ts:42:17", "src/chat/socket.ts"],
    ["/srv/build/lib/handlers/chat.js", "lib/handlers/chat.js"],
  ])("%s", (input, expected) => {
    expect(normaliseFilePath(input)).toBe(expected);
  });
});
