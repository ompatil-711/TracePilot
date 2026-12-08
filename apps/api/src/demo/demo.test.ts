import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { TracePilotClient } from "tracepilot-node";
import type { DataSource } from "typeorm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { ErrorEvent } from "../db/entities/event.js";
import { Issue } from "../db/entities/issue.js";
import { Project } from "../db/entities/project.js";
import { utcDay } from "../ingest/counters.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import {
  cookieFrom,
  createUser,
  errorOf,
  loginToken,
  testApp,
  testQueue,
} from "../test/helpers.js";
import { processEvent } from "../worker/process-event.js";
import { ensureDemoProject, rotateDemoKey } from "./demo-project.js";
import type { DemoLimits, DemoRuntime } from "./demo-routes.js";
import { findScenario } from "./scenarios.js";

const TESTER_PASSWORD = "t".repeat(12);
const OWNER_PASSWORD = "o".repeat(14);

const LIMITS: DemoLimits = {
  sessionsPerIpPerHour: 3,
  triggersPerSession: 3,
  triggerWindowMs: 10 * 60 * 1000,
  actionsPerSession: 4,
  notesInDemo: 3,
  sessionMinutes: 60,
  eventsPerDay: 60,
};

let db: DataSource;
let server: Server;
let runtime: DemoRuntime | undefined;
let projectId: string;
let apiKey: string;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

async function startServer(enabled = true) {
  const app = testApp(db, { demo: { enabled, runtime: () => runtime, limits: LIMITS } });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  runtime = {
    projectId,
    client: new TracePilotClient({
      apiKey,
      endpoint: `http://127.0.0.1:${port}`,
      flushIntervalMs: 50,
      retryBaseMs: 50,
      retryMaxDelayMs: 200,
    }),
  };
}

beforeEach(async () => {
  await resetDatabase(db);
  await testQueue().queue.obliterate({ force: true });
  projectId = (await ensureDemoProject(db)).id;
  apiKey = await rotateDemoKey(db, projectId);
  await startServer();
});

afterEach(async () => {
  await runtime?.client.close(10);
  runtime = undefined;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

async function restart(enabled: boolean) {
  await runtime?.client.close(10);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await startServer(enabled);
}

async function startSession() {
  const agent = request.agent(server);
  const res = await agent.post("/v1/demo/session");
  expect(res.status).toBe(201);
  return { agent, res };
}

async function processQueued() {
  const jobs = await testQueue().queue.getJobs(["waiting", "prioritized"]);
  for (const job of jobs) await processEvent(db, job.data);
  return jobs.length;
}

describe("demo sessions", () => {
  it("starts a session in a safe cookie", async () => {
    const { agent, res } = await startSession();
    const cookie = cookieFrom(res, "tp_demo");
    expect(cookie?.header).toMatch(/HttpOnly/);
    expect(cookie?.header).toMatch(/SameSite=Strict/);
    expect(cookie?.header).toMatch(/Path=\/v1/);
    expect((res.body as { projectId: string }).projectId).toBe(projectId);

    const status = await agent.get("/v1/demo/session");
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ projectId, triggersLeft: 3 });
  });

  it("needs a session for everything else", async () => {
    for (const res of [
      await request(server).get("/v1/demo/session"),
      await request(server).get("/v1/demo/scenarios"),
      await request(server).post("/v1/demo/scenarios/break-checkout/trigger"),
    ]) {
      expect(res.status).toBe(401);
      expect(errorOf(res).code).toBe("DEMO_SESSION_REQUIRED");
    }
  });

  it("refuses an expired session", async () => {
    const { agent } = await startSession();
    await db.query("UPDATE demo_sessions SET expires_at = now() - interval '1 second'");
    expect((await agent.get("/v1/demo/scenarios")).status).toBe(401);
  });

  it("ends a session", async () => {
    const { agent } = await startSession();
    expect((await agent.delete("/v1/demo/session")).status).toBe(204);
    expect((await agent.get("/v1/demo/scenarios")).status).toBe(401);
  });

  it("limits sessions per IP", async () => {
    for (let i = 0; i < LIMITS.sessionsPerIpPerHour; i++) {
      expect((await request(server).post("/v1/demo/session")).status).toBe(201);
    }
    const res = await request(server).post("/v1/demo/session");
    expect(res.status).toBe(429);
  });

  it("answers 503 when the demo is switched off", async () => {
    await restart(false);
    const res = await request(server).post("/v1/demo/session");
    expect(res.status).toBe(503);
    expect(errorOf(res).code).toBe("DEMO_OFF");
  });
});

describe("demo scenarios", () => {
  it("lists the prepared buttons only", async () => {
    const { agent } = await startSession();
    const res = await agent.get("/v1/demo/scenarios");
    const body = res.body as { scenarios: Record<string, unknown>[] };
    expect(body.scenarios.map((s) => s.id)).toEqual([
      "break-checkout",
      "send-50",
      "fake-password",
      "different-bug",
    ]);
    expect(body.scenarios[0]).not.toHaveProperty("run");
  });

  it("sends a scenario through the real SDK and ingest into one grouped issue", async () => {
    const { agent } = await startSession();
    const first = await agent.post("/v1/demo/scenarios/break-checkout/trigger");
    expect(first.status).toBe(202);
    expect(first.body).toEqual({ scenario: "break-checkout", events: 1, delivered: true });
    const burst = await agent.post("/v1/demo/scenarios/send-50/trigger");
    expect(burst.body).toMatchObject({ events: 50, delivered: true });
    await agent.post("/v1/demo/scenarios/different-bug/trigger");

    expect(await processQueued()).toBe(52);
    const issues = await db.getRepository(Issue).find({ order: { eventCount: "DESC" } });
    expect(issues.map((issue) => [issue.type, issue.eventCount])).toEqual([
      ["TypeError", 51],
      ["PaymentTimeoutError", 1],
    ]);
    expect(issues[0]?.culprit).toContain("applyCoupon");
  });

  it("redacts the fake password and email before storing", async () => {
    const { agent } = await startSession();
    await agent.post("/v1/demo/scenarios/fake-password/trigger");
    await processQueued();
    const event = await db.getRepository(ErrorEvent).findOneByOrFail({ projectId });
    const stored = JSON.stringify(event);
    expect(stored).not.toContain("hunter2");
    expect(stored).not.toContain("visitor@sample-shop.test");
    expect(stored).not.toContain("visitor-42");
    expect(event.message).toContain("[REDACTED]");
  });

  it("limits triggers per session", async () => {
    const { agent } = await startSession();
    for (let i = 0; i < LIMITS.triggersPerSession; i++) {
      expect((await agent.post("/v1/demo/scenarios/break-checkout/trigger")).status).toBe(202);
    }
    const res = await agent.post("/v1/demo/scenarios/break-checkout/trigger");
    expect(res.status).toBe(429);
    expect(errorOf(res).code).toBe("RATE_LIMITED");
    expect((await agent.get("/v1/demo/session")).body).toMatchObject({ triggersLeft: 0 });
  });

  it("stops at the demo's daily event budget", async () => {
    await db.query(
      "INSERT INTO usage_counters (scope, kind, day, count) VALUES ($1, 'events', $2, 59)",
      [`project:${projectId}`, utcDay()],
    );
    const { agent } = await startSession();
    const res = await agent.post("/v1/demo/scenarios/send-50/trigger");
    expect(res.status).toBe(429);
    expect(errorOf(res).code).toBe("DEMO_DAILY_LIMIT");
    expect(await testQueue().queue.count()).toBe(0);
  });

  it("refuses unknown scenarios", async () => {
    const { agent } = await startSession();
    expect((await agent.post("/v1/demo/scenarios/drop-tables/trigger")).status).toBe(404);
  });

  it("keeps the sample shop working when TracePilot is unreachable", async () => {
    const offline = new TracePilotClient({
      apiKey,
      endpoint: "http://127.0.0.1:1",
      timeoutMs: 100,
    });
    const scenario = findScenario("send-50");
    const started = Date.now();
    expect(() => scenario?.run(offline)).not.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(offline.getStats().buffered).toBe(50);
    await offline.close(0);
  });
});

describe("demo issues", () => {
  it("needs a demo session", async () => {
    expect((await request(server).get("/v1/demo/issues")).status).toBe(401);
    expect((await request(server).get(`/v1/demo/issues/${randomUUID()}`)).status).toBe(401);
  });

  it("lists the demo project's grouped issues and shows one in detail", async () => {
    const { agent } = await startSession();
    await agent.post("/v1/demo/scenarios/send-50/trigger");
    await agent.post("/v1/demo/scenarios/fake-password/trigger");
    await processQueued();

    const list = await agent.get("/v1/demo/issues");
    expect(list.status).toBe(200);
    const issues = (list.body as { issues: { id: string; type: string; eventCount: number }[] })
      .issues;
    expect(issues.map((issue) => issue.type).sort()).toEqual(["LoginError", "TypeError"]);

    const login = issues.find((issue) => issue.type === "LoginError");
    const detail = await agent.get(`/v1/demo/issues/${login?.id}`);
    expect(detail.status).toBe(200);
    const body = detail.body as { latestEvent: { message: string } | null };
    expect(body.latestEvent?.message).toContain("[REDACTED]");
    expect(JSON.stringify(detail.body)).not.toMatch(/hunter|password=\w/i);
  });

  it("never shows issues from other projects", async () => {
    const owner = await createUser(db, { email: "owner@example.com", password: OWNER_PASSWORD });
    const other = await db
      .getRepository(Project)
      .save({ name: "Private", slug: "private", kind: "owner", createdById: owner.id });
    const foreign = await db.getRepository(Issue).save({
      projectId: other.id,
      fingerprint: "f".repeat(64),
      title: "private issue",
      type: "Error",
      culprit: null,
      level: "error",
      firstSeen: new Date(),
      lastSeen: new Date(),
      eventCount: 1,
    });

    const { agent } = await startSession();
    const list = await agent.get("/v1/demo/issues");
    expect((list.body as { issues: unknown[] }).issues).toEqual([]);
    expect((await agent.get(`/v1/demo/issues/${foreign.id}`)).status).toBe(404);
  });
});

describe("demo stats", () => {
  it("needs a demo session", async () => {
    expect((await request(server).get("/v1/demo/stats")).status).toBe(401);
  });

  it("shows only the numbers of the demo project", async () => {
    const owner = await createUser(db, { email: "owner@example.com", password: OWNER_PASSWORD });
    const other = await db
      .getRepository(Project)
      .save({ name: "Private", slug: "private", kind: "owner", createdById: owner.id });
    await db.getRepository(Issue).save({
      projectId: other.id,
      fingerprint: "f".repeat(64),
      title: "private issue",
      type: "Error",
      culprit: null,
      level: "error",
      firstSeen: new Date(),
      lastSeen: new Date(),
      eventCount: 1,
    });

    const { agent } = await startSession();
    await agent.post("/v1/demo/scenarios/break-checkout/trigger");
    await processQueued();

    const res = await agent.get("/v1/demo/stats");
    expect(res.status).toBe(200);
    const body = res.body as { totals: { openIssues: number; events24h: number } };
    expect(body.totals).toMatchObject({ openIssues: 1, events24h: 1 });
  });
});

describe("demo issue actions", () => {
  async function demoIssue(): Promise<Issue> {
    return db.getRepository(Issue).save({
      projectId,
      fingerprint: "d".repeat(64),
      title: "demo checkout bug",
      type: "TypeError",
      culprit: null,
      level: "error",
      firstSeen: new Date(),
      lastSeen: new Date(),
      eventCount: 1,
    });
  }

  it("needs a demo session", async () => {
    const issue = await demoIssue();
    expect(
      (await request(server).patch(`/v1/demo/issues/${issue.id}`).send({ status: "resolved" }))
        .status,
    ).toBe(401);
    expect(
      (await request(server).post(`/v1/demo/issues/${issue.id}/notes`).send({ body: "hi" })).status,
    ).toBe(401);
  });

  it("lets a visitor resolve with a note and add a comment", async () => {
    const issue = await demoIssue();
    const { agent } = await startSession();

    const resolved = await agent
      .patch(`/v1/demo/issues/${issue.id}`)
      .send({ status: "resolved", note: "Looks fixed" });
    expect(resolved.status).toBe(200);
    const comment = await agent.post(`/v1/demo/issues/${issue.id}/notes`).send({ body: "Nice" });
    expect(comment.status).toBe(201);
    expect((comment.body as { note: { author: string; mine: boolean } }).note).toMatchObject({
      author: "demo",
      mine: false,
    });

    const detail = await agent.get(`/v1/demo/issues/${issue.id}`);
    const body = detail.body as { issue: { status: string }; notes: { kind: string }[] };
    expect(body.issue.status).toBe("resolved");
    expect(body.notes.map((n) => n.kind)).toEqual(["resolution", "comment"]);
    const audit = await db.getRepository(AuditLog).findOneByOrFail({ action: "issue.resolved" });
    expect(audit).toMatchObject({ actorId: null, projectId });
  });

  it("caps note length lower than for members", async () => {
    const issue = await demoIssue();
    const { agent } = await startSession();
    const res = await agent
      .post(`/v1/demo/issues/${issue.id}/notes`)
      .send({ body: "x".repeat(501) });
    expect(res.status).toBe(400);
  });

  it("limits changes per session", async () => {
    const issue = await demoIssue();
    const { agent } = await startSession();
    for (const status of ["resolved", "open", "ignored", "open"]) {
      expect((await agent.patch(`/v1/demo/issues/${issue.id}`).send({ status })).status).toBe(200);
    }
    const blocked = await agent.patch(`/v1/demo/issues/${issue.id}`).send({ status: "resolved" });
    expect(blocked.status).toBe(429);
    expect(errorOf(blocked).code).toBe("RATE_LIMITED");
  });

  it("stops adding notes once the demo holds enough of them", async () => {
    const issue = await demoIssue();
    const { agent } = await startSession();
    for (let index = 0; index < 3; index++) {
      const res = await agent.post(`/v1/demo/issues/${issue.id}/notes`).send({ body: `n${index}` });
      expect(res.status).toBe(201);
    }
    const full = await agent.post(`/v1/demo/issues/${issue.id}/notes`).send({ body: "one more" });
    expect(full.status).toBe(429);
    expect(errorOf(full).code).toBe("DEMO_NOTES_FULL");
  });

  it("cannot touch issues outside the demo project", async () => {
    const owner = await createUser(db, { email: "owner@example.com", password: OWNER_PASSWORD });
    const other = await db
      .getRepository(Project)
      .save({ name: "Private", slug: "private", kind: "owner", createdById: owner.id });
    const foreign = await db.getRepository(Issue).save({
      projectId: other.id,
      fingerprint: "e".repeat(64),
      title: "private issue",
      type: "Error",
      culprit: null,
      level: "error",
      firstSeen: new Date(),
      lastSeen: new Date(),
      eventCount: 1,
    });
    const { agent } = await startSession();
    expect(
      (await agent.patch(`/v1/demo/issues/${foreign.id}`).send({ status: "resolved" })).status,
    ).toBe(404);
    expect(
      (await agent.post(`/v1/demo/issues/${foreign.id}/notes`).send({ body: "hi" })).status,
    ).toBe(404);
    expect((await db.getRepository(Issue).findOneByOrFail({ id: foreign.id })).status).toBe("open");
  });
});

describe("demo access control", () => {
  it("a demo session cannot use signed-in routes or ingest", async () => {
    const { agent } = await startSession();
    expect((await agent.get("/v1/me")).status).toBe(401);
    expect((await agent.get("/v1/projects")).status).toBe(401);
    expect((await agent.get(`/v1/projects/${projectId}`)).status).toBe(401);
    expect((await agent.patch(`/v1/projects/${projectId}`).send({ name: "x" })).status).toBe(401);
    expect((await agent.delete(`/v1/projects/${projectId}`)).status).toBe(401);
    expect((await agent.get(`/v1/projects/${projectId}/keys`)).status).toBe(401);
    expect((await agent.get(`/v1/projects/${projectId}/issues`)).status).toBe(401);
    expect((await agent.post("/v1/ingest").send({ events: [] })).status).toBe(401);
  });

  it("testers and the owner cannot reach the demo project through project routes", async () => {
    await createUser(db, {
      email: "tester@example.com",
      password: TESTER_PASSWORD,
      role: "tester",
    });
    await createUser(db, { email: "owner@example.com", password: OWNER_PASSWORD });
    for (const [email, password] of [
      ["tester@example.com", TESTER_PASSWORD],
      ["owner@example.com", OWNER_PASSWORD],
    ] as const) {
      const token = await loginToken(
        server as unknown as ReturnType<typeof testApp>,
        email,
        password,
      );
      const auth = { Authorization: `Bearer ${token}` };
      expect((await request(server).get(`/v1/projects/${projectId}`).set(auth)).status).toBe(404);
      expect((await request(server).delete(`/v1/projects/${projectId}`).set(auth)).status).toBe(
        404,
      );
      expect(
        (await request(server).post(`/v1/projects/${projectId}/keys`).set(auth).send({ name: "x" }))
          .status,
      ).toBe(404);
      expect((await request(server).get(`/v1/projects/${projectId}/issues`).set(auth)).status).toBe(
        404,
      );
    }
  });
});
