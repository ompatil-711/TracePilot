import { randomUUID } from "node:crypto";
import { Worker } from "bullmq";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { Invite } from "../db/entities/invite.js";
import { Project } from "../db/entities/project.js";
import { ApiKey } from "../db/entities/api-key.js";
import { utcDay } from "../ingest/counters.js";
import { generateApiKey } from "../keys/api-key-format.js";
import { createRedis } from "../queue/redis.js";
import { createTestDataSource, resetDatabase, testRedisUrl } from "../test/database.js";
import {
  createInvite,
  createUser,
  errorOf,
  loginToken,
  testApp,
  testQueue,
} from "../test/helpers.js";
import { inviteStatus } from "./admin-queries.js";

const PASSWORD = "a-long-enough-password";
let db: DataSource;
let app: ReturnType<typeof testApp>;
let owner: { id: string; token: string };
let tester: { id: string; token: string };

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db, { demo: { enabled: true, runtime: () => undefined } });
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  await testQueue().queue.obliterate({ force: true });
  const ownerUser = await createUser(db, { email: "owner@example.com", password: PASSWORD });
  const testerUser = await createUser(db, {
    email: "tester@example.com",
    password: PASSWORD,
    role: "tester",
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  owner = { id: ownerUser.id, token: await loginToken(app, "owner@example.com", PASSWORD) };
  tester = { id: testerUser.id, token: await loginToken(app, "tester@example.com", PASSWORD) };
});

type Method = "get" | "post" | "patch" | "delete";

function call(method: Method, path: string, token?: string, body?: object, target = app) {
  const req = request(target)[method](`/v1/admin${path}`);
  if (token) void req.set("Authorization", `Bearer ${token}`);
  return body ? req.send(body) : req;
}

const ROUTES: [Method, string][] = [
  ["get", "/invites"],
  ["post", "/invites"],
  ["delete", `/invites/${randomUUID()}`],
  ["get", "/testers"],
  ["patch", `/testers/${randomUUID()}`],
  ["delete", `/testers/${randomUUID()}`],
  ["get", "/usage"],
  ["get", "/queue"],
  ["get", "/switches"],
  ["patch", "/switches"],
];

describe("admin access", () => {
  it.each(ROUTES)("%s %s refuses visitors and testers", async (method, path) => {
    expect((await call(method, path)).status).toBe(401);
    expect((await call(method, path, tester.token)).status).toBe(403);
  });
});

describe("admin invites", () => {
  it("creates a code that works for one signup, and never lists the code", async () => {
    const created = await call("post", "/invites", owner.token, { days: 3 });
    expect(created.status).toBe(201);
    const { code } = created.body as { code: string };
    expect(code).toMatch(/^tpi_/);

    const signup = (email: string) =>
      request(app).post("/v1/auth/signup").send({ inviteCode: code, email, password: PASSWORD });
    expect((await signup("new@example.com")).status).toBe(201);
    expect((await signup("second@example.com")).status).toBe(400);

    const list = await call("get", "/invites", owner.token);
    expect(list.body).toMatchObject({ invites: [{ status: "used", usedBy: "new@example.com" }] });
    expect(JSON.stringify(list.body)).not.toContain(code);
    expect(JSON.stringify(list.body)).not.toContain("codeHash");
  });

  it.each([{ days: 0 }, { days: 31 }, { days: "7" }, { extra: true }])(
    "refuses %j",
    async (body) => {
      expect((await call("post", "/invites", owner.token, body)).status).toBe(400);
    },
  );

  it("cancels an unused invite, and refuses a used or unknown one", async () => {
    const open = await createInvite(db, { code: "tpi_open_code", createdById: owner.id });
    const used = await createInvite(db, { code: "tpi_used_code", createdById: owner.id });
    await db
      .getRepository(Invite)
      .update({ id: used.id }, { usedAt: new Date(), usedById: tester.id });

    expect((await call("delete", `/invites/${open.id}`, owner.token)).status).toBe(204);
    const signup = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "tpi_open_code", email: "late@example.com", password: PASSWORD });
    expect(errorOf(signup).code).toBe("INVALID_INVITE");

    expect((await call("delete", `/invites/${used.id}`, owner.token)).status).toBe(409);
    expect((await call("delete", `/invites/${randomUUID()}`, owner.token)).status).toBe(404);
    expect((await call("delete", "/invites/abc", owner.token)).status).toBe(400);
    expect(await db.getRepository(AuditLog).countBy({ action: "invite.cancelled" })).toBe(1);
  });

  it("reads the invite status", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    const later = new Date("2026-12-13T00:00:00Z");
    expect(inviteStatus({ usedAt: null, expiresAt: later }, now)).toBe("unused");
    expect(inviteStatus({ usedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(inviteStatus({ usedAt: now, expiresAt: now }, now)).toBe("used");
  });
});

async function testerProject() {
  const project = await db
    .getRepository(Project)
    .save({ name: "Tester app", slug: "tester-app", kind: "tester", createdById: tester.id });
  const key = generateApiKey();
  await db.getRepository(ApiKey).save({
    projectId: project.id,
    name: "test",
    prefix: key.prefix,
    keyHash: key.hash,
    lastUsedAt: null,
    revokedAt: null,
  });
  return { project, key: key.key };
}

const traceEvent = () => ({
  eventId: randomUUID(),
  timestamp: new Date().toISOString(),
  type: "Error",
  message: "boom",
  stack: [],
});

const ingest = (key: string, target = app) =>
  request(target)
    .post("/v1/ingest")
    .set("X-Api-Key", key)
    .send({ events: [traceEvent()] });

describe("admin numbers", () => {
  it("shows testers with today's events, and today's usage against the limits", async () => {
    const { project, key } = await testerProject();
    expect((await ingest(key)).status).toBe(202);
    await db.query(
      "INSERT INTO usage_counters (scope, kind, day, count) VALUES ($1, 'events', '2026-01-01', 99)",
      [`project:${project.id}`],
    );

    const testers = await call("get", "/testers", owner.token);
    expect(testers.body).toMatchObject({
      testers: [{ email: "tester@example.com", projects: 1, eventsToday: 1 }],
    });
    expect(JSON.stringify(testers.body)).not.toContain("argon2");

    const usage = await call("get", "/usage", owner.token);
    expect(usage.body).toEqual({
      day: utcDay(),
      testers: { events: 1, limit: 1000 },
      projects: [{ id: project.id, name: "Tester app", kind: "tester", events: 1, limit: 200 }],
    });
  });

  it("shows queue counts and failed jobs without event data", async () => {
    const { project, key } = await testerProject();
    await ingest(key);
    const { queue } = testQueue();
    const connection = createRedis(testRedisUrl(), { forWorker: true });
    const failed = await queue.add(
      "event",
      {
        projectId: project.id,
        receivedAt: new Date().toISOString(),
        event: { ...traceEvent(), message: "private event text" } as never,
      },
      { attempts: 1, lifo: true },
    );
    const worker = new Worker(
      queue.name,
      () => Promise.reject(new Error("could not store for dev@example.com")),
      {
        connection,
        prefix: queue.opts.prefix,
        autorun: false,
      },
    );
    const done = new Promise<void>((resolve) => {
      worker.on("failed", (job) => {
        if (job?.id === failed.id) resolve();
      });
    });
    void worker.run();
    await done;
    await worker.close();
    await connection.quit();

    const res = await call("get", "/queue", owner.token);
    expect(res.body).toMatchObject({
      counts: { failed: 1 },
      failed: [{ projectId: project.id, attempts: 1, reason: "could not store for [REDACTED]" }],
    });
    expect(JSON.stringify(res.body)).not.toContain("private event text");
  });
});

describe("admin switches", () => {
  const flip = (name: string, enabled: boolean, target = app) =>
    call("patch", "/switches", owner.token, { name, enabled }, target);

  it("starts with everything on and unlocked", async () => {
    const res = await call("get", "/switches", owner.token);
    expect(res.body).toEqual({
      switches: ["demo", "tester_signup", "tester_ingest", "tester_ai"].map((name) => ({
        name,
        enabled: true,
        locked: false,
        updatedAt: null,
      })),
    });
  });

  it("stops and restarts tester ingest without a restart, for every API instance", async () => {
    const { key } = await testerProject();
    const otherInstance = testApp(db);
    expect((await flip("tester_ingest", false)).status).toBe(200);
    for (const target of [app, otherInstance]) {
      const paused = await ingest(key, target);
      expect(paused.status).toBe(503);
      expect(errorOf(paused).code).toBe("INGEST_PAUSED");
    }
    await flip("tester_ingest", true);
    expect((await ingest(key)).status).toBe(202);
    const actions = await db.getRepository(AuditLog).findBy({ targetType: "switch" });
    expect(actions.map((a) => a.action).sort()).toEqual(["switch.turned_off", "switch.turned_on"]);
    expect(actions.every((a) => a.actorId === owner.id)).toBe(true);
  });

  it("stops signup but not login, and keeps the invite unused", async () => {
    const invite = await createInvite(db, { code: "tpi_open_code", createdById: owner.id });
    await flip("tester_signup", false);
    const signup = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "tpi_open_code", email: "late@example.com", password: PASSWORD });
    expect(signup.status).toBe(503);
    expect(errorOf(signup).code).toBe("SIGNUP_PAUSED");
    expect((await db.getRepository(Invite).findOneByOrFail({ id: invite.id })).usedAt).toBeNull();
    await expect(loginToken(app, "tester@example.com", PASSWORD)).resolves.toBeTruthy();
  });

  it("stops the demo", async () => {
    await flip("demo", false);
    expect(errorOf(await request(app).post("/v1/demo/session")).code).toBe("DEMO_OFF");
    await flip("demo", true);
    expect(errorOf(await request(app).post("/v1/demo/session")).code).toBe("DEMO_NOT_READY");
  });

  it("cannot turn on what the server settings turned off", async () => {
    const locked = testApp(db, { testerIngestEnabled: false, testerSignupEnabled: false });
    const list = await call("get", "/switches", owner.token, undefined, locked);
    expect(list.body).toMatchObject({
      switches: [
        { name: "demo", enabled: false, locked: true },
        { name: "tester_signup", enabled: false, locked: true },
        { name: "tester_ingest", enabled: false, locked: true },
        { name: "tester_ai", enabled: true, locked: false },
      ],
    });
    expect((await flip("tester_ingest", true, locked)).status).toBe(409);
  });

  it("refuses unknown switches", async () => {
    expect((await flip("everything", false)).status).toBe(400);
  });
});
