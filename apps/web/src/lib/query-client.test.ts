import { describe, expect, it } from "vitest";
import { ApiError, NETWORK_ERROR } from "./api";
import { shouldRetry } from "./query-client";

describe("shouldRetry", () => {
  it("never retries a request the server refused", () => {
    expect(shouldRetry(0, new ApiError(404, "NOT_FOUND", "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(429, "RATE_LIMITED", "x"))).toBe(false);
  });

  it("retries server and network errors twice", () => {
    expect(shouldRetry(0, new ApiError(503, "DEMO_NOT_READY", "x"))).toBe(true);
    expect(shouldRetry(1, new ApiError(0, NETWORK_ERROR, "x"))).toBe(true);
    expect(shouldRetry(2, new ApiError(500, "INTERNAL", "x"))).toBe(false);
  });
});
