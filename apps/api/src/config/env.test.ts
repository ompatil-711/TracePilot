import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENV_KEYS, loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5433/db",
  AUTH_SECRET: "x".repeat(40),
  REDIS_URL: "redis://localhost:6379",
};

describe("loadEnv", () => {
  it("applies safe defaults", () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.CORS_ORIGINS).toEqual([]);
    expect(env.TRUST_PROXY_HOPS).toBe(0);
    expect(env.TESTER_INGEST_ENABLED).toBe(true);
  });

  it("splits CORS origins", () => {
    const env = loadEnv({
      ...base,
      CORS_ORIGINS: "http://localhost:5173, https://tracepilot.example",
    });
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:5173", "https://tracepilot.example"]);
  });

  it("rejects a missing database URL", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it("rejects a CORS entry that is not an http(s) URL", () => {
    expect(() => loadEnv({ ...base, CORS_ORIGINS: "*" })).toThrow(/Invalid configuration/);
  });
});

describe("AUTH_SECRET", () => {
  it("is required and must be long", () => {
    expect(() => loadEnv({ ...base, AUTH_SECRET: undefined })).toThrow(/AUTH_SECRET/);
    expect(() => loadEnv({ ...base, AUTH_SECRET: "short" })).toThrow(/at least 32/);
  });
});

describe("ingest settings", () => {
  it("needs a redis URL", () => {
    expect(() => loadEnv({ ...base, REDIS_URL: undefined })).toThrow(/REDIS_URL/);
    expect(() => loadEnv({ ...base, REDIS_URL: "http://localhost" })).toThrow(/REDIS_URL/);
  });

  it("defaults to 5 worker jobs at a time and a pool of 10, within safe bounds", () => {
    const env = loadEnv(base);
    expect(env.WORKER_CONCURRENCY).toBe(5);
    expect(env.DB_POOL_SIZE).toBe(10);
    expect(loadEnv({ ...base, WORKER_CONCURRENCY: "20" }).WORKER_CONCURRENCY).toBe(20);
    expect(() => loadEnv({ ...base, WORKER_CONCURRENCY: "0" })).toThrow(/WORKER_CONCURRENCY/);
    expect(() => loadEnv({ ...base, DB_POOL_SIZE: "500" })).toThrow(/DB_POOL_SIZE/);
  });

  it("reads the tester ingest switch", () => {
    expect(loadEnv({ ...base, TESTER_INGEST_ENABLED: "false" }).TESTER_INGEST_ENABLED).toBe(false);
  });
});

describe("production database safety", () => {
  const prod = { ...base, NODE_ENV: "production" };

  it("requires SSL for a remote database in production", () => {
    expect(() =>
      loadEnv({ ...prod, DATABASE_URL: "postgresql://u:p@db.neon.example/tracepilot" }),
    ).toThrow(/sslmode=require/);
    expect(
      loadEnv({
        ...prod,
        DATABASE_URL: "postgresql://u:p@db.neon.example/tracepilot?sslmode=require",
      }).NODE_ENV,
    ).toBe("production");
  });

  it("allows a local database without SSL", () => {
    expect(loadEnv(prod).NODE_ENV).toBe("production");
  });

  it("checks the shape of SELF_REPORT_KEY", () => {
    expect(() => loadEnv({ ...base, SELF_REPORT_KEY: "nope" })).toThrow(/SELF_REPORT_KEY/);
    expect(loadEnv(base).SELF_REPORT_KEY).toBeUndefined();
    expect(loadEnv({ ...base, SELF_REPORT_KEY: "" }).SELF_REPORT_KEY).toBeUndefined();
  });
});

describe("AI settings", () => {
  it("keeps AI off by default", () => {
    const env = loadEnv(base);
    expect(env.AI_PROVIDER).toBe("off");
    expect(env.GEMINI_API_KEY).toBeUndefined();
  });

  it("needs a Gemini key when the provider is gemini", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "gemini" })).toThrow(/GEMINI_API_KEY/);
    expect(() => loadEnv({ ...base, AI_PROVIDER: "gemini", GEMINI_API_KEY: "" })).toThrow(
      /GEMINI_API_KEY/,
    );
    const env = loadEnv({ ...base, AI_PROVIDER: "gemini", GEMINI_API_KEY: "x".repeat(39) });
    expect(env.AI_PROVIDER).toBe("gemini");
  });

  it("rejects an unknown provider", () => {
    expect(() => loadEnv({ ...base, AI_PROVIDER: "openai" })).toThrow(/AI_PROVIDER/);
  });
});

describe(".env.example", () => {
  const example = readFileSync(new URL("../../../../.env.example", import.meta.url), "utf8");
  const listed = new Set(
    [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]),
  );

  it("lists every setting the API reads", () => {
    expect(ENV_KEYS.filter((key) => !listed.has(key))).toEqual([]);
  });

  it("lists nothing the API does not read, except the local database password", () => {
    const known = new Set([...ENV_KEYS, "POSTGRES_PASSWORD"]);
    expect([...listed].filter((key) => key !== undefined && !known.has(key))).toEqual([]);
  });
});
