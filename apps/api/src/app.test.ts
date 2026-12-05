import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorOf, testApp } from "./test/helpers.js";

describe("app basics", () => {
  const app = testApp();

  it("answers the health check", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("returns a JSON 404 for unknown routes, with the request id", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe("NOT_FOUND");
    expect(errorOf(res).requestId).toBe(res.headers["x-request-id"]);
  });

  it("creates a request id when none is sent", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a safe incoming request id", async () => {
    const res = await request(app).get("/health").set("X-Request-Id", "trace-abc12345");
    expect(res.headers["x-request-id"]).toBe("trace-abc12345");
  });

  it("replaces an unsafe incoming request id", async () => {
    const res = await request(app).get("/health").set("X-Request-Id", "bad id<script>");
    expect(res.headers["x-request-id"]).not.toBe("bad id<script>");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("sends security headers and no-store, and hides Express", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows CORS only for listed origins", async () => {
    const allowed = await request(app).get("/health").set("Origin", "http://localhost:5173");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const other = await request(app).get("/health").set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await request(app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("INVALID_JSON");
  });

  it("rejects bodies over 100 kb with 413", async () => {
    const res = await request(app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ big: "x".repeat(110 * 1024) }));
    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe("PAYLOAD_TOO_LARGE");
  });
});
