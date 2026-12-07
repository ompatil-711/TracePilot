import express from "express";
import pino from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { isQuietRequest, requestLogger } from "./request-logger.js";

function appWithCapturedLogs() {
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { level: "info" },
    { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const app = express();
  app.use(requestLogger(logger));
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/ready", (_req, res) => res.json({ status: "ready" }));
  app.get("/v1/things", (_req, res) => res.status(404).json({ error: "nope" }));
  return { app, lines };
}

describe("isQuietRequest", () => {
  it("is true only for GET or HEAD on /health", () => {
    expect(isQuietRequest({ method: "GET", url: "/health" })).toBe(true);
    expect(isQuietRequest({ method: "HEAD", url: "/health?x=1" })).toBe(true);
    expect(isQuietRequest({ method: "POST", url: "/health" })).toBe(false);
    expect(isQuietRequest({ method: "GET", url: "/healthz" })).toBe(false);
    expect(isQuietRequest({ method: "GET", url: "/ready" })).toBe(false);
    expect(isQuietRequest({ method: "GET", url: undefined })).toBe(false);
  });
});

describe("request logger", () => {
  it("skips health checks but logs other requests", async () => {
    const { app, lines } = appWithCapturedLogs();
    await request(app).get("/health");
    await request(app).get("/ready");
    const urls = lines.map((line) => (line.req as { url: string }).url);
    expect(urls).toEqual(["/ready"]);
  });

  it("logs only the status code of the response, not its headers", async () => {
    const { app, lines } = appWithCapturedLogs();
    await request(app).get("/v1/things");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.res).toEqual({ statusCode: 404 });
    expect(lines[0]?.level).toBe(40);
  });
});
