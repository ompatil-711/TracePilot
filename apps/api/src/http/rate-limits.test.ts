import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, testApp } from "../test/helpers.js";
import { DEFAULT_AUTH_LIMITS } from "./rate-limits.js";

const PASSWORD = "correct-horse-battery";
let db: DataSource;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  await createUser(db, { email: "om@example.com", password: PASSWORD });
});

const realLimitsApp = () => testApp(db, ["http://localhost:5173"], DEFAULT_AUTH_LIMITS);

describe("login rate limits", () => {
  it("blocks an email after 5 failed attempts, even with the right password", async () => {
    const app = realLimitsApp();
    const attempt = (password: string) =>
      request(app).post("/v1/auth/login").send({ email: "om@example.com", password });

    for (let i = 0; i < DEFAULT_AUTH_LIMITS.loginFailuresPerEmail; i++) {
      expect((await attempt("wrong-password")).status).toBe(401);
    }
    const blocked = await attempt(PASSWORD);
    expect(blocked.status).toBe(429);
    expect(errorOf(blocked).code).toBe("RATE_LIMITED");
    expect(blocked.headers["ratelimit-policy"]).toBeDefined();
  });

  it("does not count successful logins", async () => {
    const app = realLimitsApp();
    for (let i = 0; i < DEFAULT_AUTH_LIMITS.loginFailuresPerEmail + 2; i++) {
      const res = await request(app)
        .post("/v1/auth/login")
        .send({ email: "om@example.com", password: PASSWORD });
      expect(res.status).toBe(200);
    }
  });

  it("counts other spellings of the same email together", async () => {
    const app = realLimitsApp();
    const spellings = ["om@example.com", "OM@example.com", " Om@Example.com "];
    for (let i = 0; i < DEFAULT_AUTH_LIMITS.loginFailuresPerEmail; i++) {
      await request(app)
        .post("/v1/auth/login")
        .send({ email: spellings[i % spellings.length], password: "wrong-password" });
    }
    const res = await request(app)
      .post("/v1/auth/login")
      .send({ email: "om@example.com", password: PASSWORD });
    expect(res.status).toBe(429);
  });
});

describe("signup rate limit", () => {
  it("allows 5 signup attempts per hour from one address", async () => {
    const app = realLimitsApp();
    const body = { inviteCode: "not-a-real-code", email: "x@example.com", password: PASSWORD };
    for (let i = 0; i < DEFAULT_AUTH_LIMITS.signupPerHour; i++) {
      expect((await request(app).post("/v1/auth/signup").send(body)).status).toBe(400);
    }
    expect((await request(app).post("/v1/auth/signup").send(body)).status).toBe(429);
  });
});

describe("/ready", () => {
  it("is ready when the database answers", async () => {
    const res = await request(testApp(db)).get("/ready");
    expect(res.status).toBe(200);
  });

  it("is not ready without a database", async () => {
    const res = await request(testApp()).get("/ready");
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe("NOT_READY");
  });
});
