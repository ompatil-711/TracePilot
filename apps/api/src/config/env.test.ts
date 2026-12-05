import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const base = { DATABASE_URL: "postgresql://user:pass@localhost:5433/db" };

describe("loadEnv", () => {
  it("applies safe defaults", () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.CORS_ORIGINS).toEqual([]);
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it("splits CORS origins", () => {
    const env = loadEnv({
      ...base,
      CORS_ORIGINS: "http://localhost:5173, https://tracepilot.example",
    });
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:5173", "https://tracepilot.example"]);
  });

  it("rejects a missing database URL", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a CORS entry that is not an http(s) URL", () => {
    expect(() => loadEnv({ ...base, CORS_ORIGINS: "*" })).toThrow(/Invalid configuration/);
  });
});
