import { randomUUID } from "node:crypto";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApiKey } from "./db/entities/api-key.js";
import { ErrorEvent } from "./db/entities/event.js";
import { IssueNote } from "./db/entities/issue-note.js";
import { Issue } from "./db/entities/issue.js";
import { Project } from "./db/entities/project.js";
import { User } from "./db/entities/user.js";
import { createTestDataSource, resetDatabase } from "./test/database.js";
import {
  cookieFrom,
  createInvite,
  createUser,
  errorOf,
  loginToken,
  testApp,
  testQueue,
} from "./test/helpers.js";
import { processEvent } from "./worker/process-event.js";

const PASSWORD = "a-long-enough-password";
let db: DataSource;
let app: ReturnType<typeof testApp>;

interface Tester {
  userId: string;
  token: string;
  refreshCookie: string;
  projectId: string;
  keyId: string;
  key: string;
  issueId: string;
}

let ownerToken: string;
let alice: Tester;
let bob: Tester;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function drainQueue() {
  const { queue } = testQueue();
  const jobs = await queue.getJobs(["waiting", "prioritized", "delayed"]);
  for (const job of jobs) {
    await processEvent(db, job.data);
    await job.remove();
  }
}

async function testerJourney(name: string, ownerId: string, errorType: string): Promise<Tester> {
  const code = `invite-${name}-${randomUUID()}`;
  await createInvite(db, { code, createdById: ownerId });
  const signup = await request(app)
    .post("/v1/auth/signup")
    .send({ inviteCode: code, email: `${name}@example.com`, password: PASSWORD });
  expect(signup.status).toBe(201);
  const session = signup.body as { accessToken: string; user: { id: string } };
  const token = session.accessToken;
  const refreshCookie = cookieFrom(signup, "tp_rt")?.pair ?? "";

  const project = await request(app)
    .post("/v1/projects")
    .set(auth(token))
    .send({ name: `${name} app` });
  expect(project.status).toBe(201);
  const projectId = (project.body as { project: { id: string } }).project.id;

  const created = await request(app)
    .post(`/v1/projects/${projectId}/keys`)
    .set(auth(token))
    .send({ name: "sdk" });
  expect(created.status).toBe(201);
  const { key, apiKey } = created.body as { key: string; apiKey: { id: string } };

  const sent = await request(app)
    .post("/v1/ingest")
    .set("X-Api-Key", key)
    .send({
      events: [
        {
          eventId: randomUUID(),
          timestamp: new Date().toISOString(),
          type: errorType,
          message: `${name} broke`,
          stack: [{ file: `/app/src/${name}.ts`, function: "run", line: 1, inApp: true }],
        },
      ],
    });
  expect(sent.status).toBe(202);
  await drainQueue();

  const issue = await db.getRepository(Issue).findOneByOrFail({ projectId });
  return {
    userId: session.user.id,
    token,
    refreshCookie,
    projectId,
    keyId: apiKey.id,
    key,
    issueId: issue.id,
  };
}

beforeEach(async () => {
  await resetDatabase(db);
  await testQueue().queue.obliterate({ force: true });
  const owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });
  ownerToken = await loginToken(app, "owner@example.com", PASSWORD);
  alice = await testerJourney("alice", owner.id, "AliceError");
  bob = await testerJourney("bob", owner.id, "BobError");
});

type Method = "get" | "post" | "patch" | "delete";

function projectRoutes(t: Tester): [Method, string, object?][] {
  const base = `/v1/projects/${t.projectId}`;
  return [
    ["get", base],
    ["patch", base, { name: "Taken over" }],
    ["delete", base],
    ["get", `${base}/stats`],
    ["get", `${base}/issues`],
    ["get", `${base}/issues/${t.issueId}`],
    ["patch", `${base}/issues/${t.issueId}`, { status: "resolved" }],
    ["post", `${base}/issues/${t.issueId}/notes`, { body: "hello from someone else" }],
    ["get", `${base}/keys`],
    ["post", `${base}/keys`, { name: "stolen" }],
    ["delete", `${base}/keys/${t.keyId}`],
  ];
}

function call(method: Method, path: string, headers: Record<string, string>, body?: object) {
  const req = request(app)[method](path).set(headers);
  return body ? req.send(body) : req;
}

async function expectAliceUntouched() {
  const project = await db.getRepository(Project).findOneByOrFail({ id: alice.projectId });
  expect(project.name).toBe("alice app");
  const issue = await db.getRepository(Issue).findOneByOrFail({ id: alice.issueId });
  expect(issue.status).toBe("open");
  expect(await db.getRepository(IssueNote).countBy({ issueId: alice.issueId })).toBe(0);
  expect(await db.getRepository(ApiKey).countBy({ projectId: alice.projectId })).toBe(1);
  const key = await db.getRepository(ApiKey).findOneByOrFail({ id: alice.keyId });
  expect(key.revokedAt).toBeNull();
}

describe("tester isolation", () => {
  it("each tester sees only their own project", async () => {
    const me = await request(app).get("/v1/me").set(auth(bob.token));
    const projects = (me.body as { projects: { id: string }[] }).projects.map((p) => p.id);
    expect(projects).toEqual([bob.projectId]);

    const list = await request(app).get("/v1/projects").set(auth(bob.token));
    expect((list.body as { projects: { id: string }[] }).projects.map((p) => p.id)).toEqual([
      bob.projectId,
    ]);
  });

  it("every route on another tester's project answers 404 and changes nothing", async () => {
    for (const [method, path, body] of projectRoutes(alice)) {
      const res = await call(method, path, auth(bob.token), body);
      expect({ method, path, status: res.status }).toEqual({ method, path, status: 404 });
    }
    await expectAliceUntouched();
  });

  it("another tester's issue or key id is not found through your own project", async () => {
    const mine = `/v1/projects/${bob.projectId}`;
    const attempts: [Method, string, object?][] = [
      ["get", `${mine}/issues/${alice.issueId}`],
      ["patch", `${mine}/issues/${alice.issueId}`, { status: "ignored" }],
      ["post", `${mine}/issues/${alice.issueId}/notes`, { body: "sneaky" }],
      ["delete", `${mine}/keys/${alice.keyId}`],
    ];
    for (const [method, path, body] of attempts) {
      const res = await call(method, path, auth(bob.token), body);
      expect({ path, status: res.status }).toEqual({ path, status: 404 });
    }
    await expectAliceUntouched();
  });

  it("a key only ever writes into its own project", async () => {
    const aliceTypes = await db.getRepository(ErrorEvent).findBy({ projectId: alice.projectId });
    const bobTypes = await db.getRepository(ErrorEvent).findBy({ projectId: bob.projectId });
    expect(aliceTypes.map((e) => e.message)).toEqual(["alice broke"]);
    expect(bobTypes.map((e) => e.message)).toEqual(["bob broke"]);

    const list = await request(app)
      .get(`/v1/projects/${bob.projectId}/issues`)
      .set(auth(bob.token));
    const issues = (list.body as { issues: { id: string }[] }).issues.map((i) => i.id);
    expect(issues).not.toContain(alice.issueId);
    expect(issues).toHaveLength(1);
  });

  it("the site owner cannot read a tester's project either", async () => {
    for (const [method, path] of projectRoutes(alice).filter(([m]) => m === "get")) {
      const res = await call(method, path, auth(ownerToken));
      expect({ path, status: res.status }).toEqual({ path, status: 404 });
    }
  });

  it("a tester cannot reach admin routes or make a second project", async () => {
    expect((await request(app).get("/v1/admin/testers").set(auth(bob.token))).status).toBe(403);
    const second = await request(app)
      .post("/v1/projects")
      .set(auth(bob.token))
      .send({ name: "another" });
    expect(second.status).toBe(409);
  });

  it("a demo cookie or an API key is not a login for project routes", async () => {
    const path = `/v1/projects/${alice.projectId}/issues`;
    expect((await request(app).get(path).set("Cookie", "tp_demo=anything")).status).toBe(401);
    expect((await request(app).get(path).set("X-Api-Key", alice.key)).status).toBe(401);
  });
});

describe("once a tester expires", () => {
  beforeEach(async () => {
    await db
      .getRepository(User)
      .update({ id: alice.userId }, { expiresAt: new Date(Date.now() - 1000) });
  });

  it("the access token, the refresh cookie and the API key all stop working", async () => {
    expect((await request(app).get("/v1/me").set(auth(alice.token))).status).toBe(401);

    const refresh = await request(app).post("/v1/auth/refresh").set("Cookie", alice.refreshCookie);
    expect(refresh.status).toBe(401);

    const ingest = await request(app)
      .post("/v1/ingest")
      .set("X-Api-Key", alice.key)
      .send({ events: [] });
    expect(ingest.status).toBe(403);
    expect(errorOf(ingest).code).toBe("ACCOUNT_EXPIRED");
  });

  it("the other tester carries on as before", async () => {
    expect((await request(app).get("/v1/me").set(auth(bob.token))).status).toBe(200);
  });
});
