import { randomUUID } from "node:crypto";
import { FakeLlmProvider } from "@tracepilot/ai";
import request from "supertest";
import { TracePilotClient } from "tracepilot-node";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deriveKeys } from "../auth/crypto.js";
import { signAccessToken } from "../auth/tokens.js";
import { Issue } from "../db/entities/issue.js";
import { ProjectMember, type ProjectRole } from "../db/entities/project-member.js";
import { AuditLog } from "../db/entities/audit-log.js";
import { User, type UserRole } from "../db/entities/user.js";
import { ensureDemoProject, rotateDemoKey } from "../demo/demo-project.js";
import type { DemoRuntime } from "../demo/demo-routes.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import {
  cookieFrom,
  createInvite,
  createUser,
  errorOf,
  TEST_AUTH_SECRET,
  testApp,
  testQueue,
} from "../test/helpers.js";
import { processEvent } from "../worker/process-event.js";
import {
  ACCESS_LEVELS,
  renderRouteTable,
  replaceRouteTable,
  ROUTE_POLICY,
  sameTable,
  type Access,
  type RoutePolicy,
} from "./route-policy.js";

const CALLERS = [
  "anonymous",
  "apiKey",
  "demo",
  "siteOwner",
  "member",
  "viewer",
  "outsider",
  "expired",
] as const;
type Caller = (typeof CALLERS)[number];

const ALLOWED: Record<Access, readonly Caller[]> = {
  public: CALLERS,
  api_key: ["apiKey"],
  demo: ["demo"],
  signed_in: ["siteOwner", "member", "viewer", "outsider"],
  site_owner: ["siteOwner"],
  project_viewer: ["siteOwner", "member", "viewer"],
  project_member: ["siteOwner", "member"],
  project_owner: ["siteOwner"],
};

const answer = {
  summary: "A value is missing.",
  likelyCause: "A lookup returned nothing.",
  suggestedFixes: ["Check the lookup result."],
  confidence: "medium",
  citations: [],
};

let db: DataSource;
let app: ReturnType<typeof testApp>;
let runtime: DemoRuntime | undefined;
let passwordHash: string;
const jwtKey = deriveKeys(TEST_AUTH_SECRET).jwtKey;

interface World {
  headers: Record<Caller, Record<string, string>>;
  params: Record<string, string>;
  demoIssueId: string;
  inviteCode: string;
  apiKey: string;
}

const SEED_PASSWORD = "x".repeat(16);
const WORLD_TIMEOUT_MS = 15_000;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db, {
    demo: {
      enabled: true,
      runtime: () => runtime,
      limits: {
        sessionsPerIpPerHour: 10_000,
        triggersPerSession: 10_000,
        triggerWindowMs: 60_000,
        actionsPerSession: 10_000,
        notesInDemo: 10_000,
        sessionMinutes: 60,
        eventsPerDay: 10_000,
      },
    },
    llm: new FakeLlmProvider(() => answer),
  });
  await resetDatabase(db);
  passwordHash = (await createUser(db, { email: "seed@example.com", password: SEED_PASSWORD }))
    .passwordHash;
});

afterAll(async () => {
  await runtime?.client.close(0);
  await db.destroy();
});

async function addUser(email: string, role: UserRole, expiresAt: Date | null = null) {
  const user = await db.getRepository(User).save(
    db.getRepository(User).create({
      email,
      passwordHash,
      role,
      aiAllowed: false,
      aiConsentAt: null,
      lastLoginAt: null,
      expiresAt,
    }),
  );
  return { user, token: await signAccessToken(jwtKey, { userId: user.id, role }) };
}

async function drainQueue() {
  const { queue } = testQueue();
  for (const job of await queue.getJobs(["waiting", "prioritized", "delayed"])) {
    await processEvent(db, job.data);
    await job.remove();
  }
}

async function sendEvent(key: string, type: string) {
  const res = await request(app)
    .post("/v1/ingest")
    .set("x-api-key", key)
    .send({
      events: [
        {
          eventId: randomUUID(),
          timestamp: new Date().toISOString(),
          type,
          message: `${type} happened`,
          stack: [{ file: "/app/src/run.ts", function: "run", line: 1, inApp: true }],
        },
      ],
    });
  expect(res.status).toBe(202);
  await drainQueue();
}

async function buildWorld(): Promise<World> {
  await resetDatabase(db);
  await testQueue().queue.obliterate({ force: true });
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const owner = await addUser("owner@example.com", "owner");
  const member = await addUser("member@example.com", "tester");
  const viewer = await addUser("viewer@example.com", "tester");
  const outsider = await addUser("outsider@example.com", "tester");
  const expired = await addUser("expired@example.com", "tester", new Date(Date.now() - 1000));

  const created = await request(app)
    .post("/v1/projects")
    .set(bearer(owner.token))
    .send({ name: "Shop" });
  expect(created.status).toBe(201);
  const projectId = (created.body as { project: { id: string } }).project.id;
  await request(app).post("/v1/projects").set(bearer(outsider.token)).send({ name: "Other" });
  const members = db.getRepository(ProjectMember);
  for (const [userId, role] of [
    [member.user.id, "member"],
    [viewer.user.id, "viewer"],
    [expired.user.id, "owner"],
  ] as [string, ProjectRole][]) {
    await members.insert({ projectId, userId, role });
  }

  const keyRes = await request(app)
    .post(`/v1/projects/${projectId}/keys`)
    .set(bearer(owner.token))
    .send({ name: "sdk" });
  const { key, apiKey } = keyRes.body as { key: string; apiKey: { id: string } };
  await sendEvent(key, "ShopError");
  const issue = await db.getRepository(Issue).findOneByOrFail({ projectId });

  const inviteCode = `invite-${randomUUID()}`;
  const invite = await createInvite(db, { code: inviteCode, createdById: owner.user.id });

  const demoProjectId = (await ensureDemoProject(db)).id;
  const demoKey = await rotateDemoKey(db, demoProjectId);
  await runtime?.client.close(0);
  runtime = {
    projectId: demoProjectId,
    client: new TracePilotClient({
      apiKey: demoKey,
      endpoint: "http://127.0.0.1:9",
      flushIntervalMs: 60_000,
    }),
  };
  await sendEvent(demoKey, "DemoError");
  const demoIssue = await db.getRepository(Issue).findOneByOrFail({ projectId: demoProjectId });
  const session = await request(app).post("/v1/demo/session");
  expect(session.status).toBe(201);
  const demoCookie = cookieFrom(session, "tp_demo")?.pair ?? "";
  expect(demoCookie).not.toBe("");

  return {
    headers: {
      anonymous: {},
      apiKey: { "x-api-key": key },
      demo: { Cookie: demoCookie },
      siteOwner: bearer(owner.token),
      member: bearer(member.token),
      viewer: bearer(viewer.token),
      outsider: bearer(outsider.token),
      expired: bearer(expired.token),
    },
    params: {
      id: projectId,
      keyId: apiKey.id,
      inviteId: invite.id,
      issueId: issue.id,
      userId: member.user.id,
    },
    demoIssueId: demoIssue.id,
    inviteCode,
    apiKey: key,
  };
}

function fill(route: RoutePolicy, world: World): string {
  const params = route.path.startsWith("/v1/demo")
    ? { ...world.params, issueId: world.demoIssueId, id: "break-checkout" }
    : world.params;
  return route.path.replace(/:(\w+)/g, (_match, name: string) => {
    const value = params[name];
    if (!value) throw new Error(`No value for :${name} in ${route.path}`);
    return value;
  });
}

function call(route: RoutePolicy, path: string, headers: Record<string, string>) {
  const method = route.method.toLowerCase() as "get" | "post" | "patch" | "delete";
  let req = request(app)[method](path);
  for (const [name, value] of Object.entries(headers)) req = req.set(name, value);
  return route.method === "GET" || route.method === "DELETE" ? req : req.send({});
}

function deniedAs(status: number, code: string | undefined): boolean {
  return (
    status === 401 ||
    (status === 403 && code === "FORBIDDEN") ||
    (status === 404 && code === "NOT_FOUND")
  );
}

interface Layer {
  rawPath?: unknown;
  route?: { path: unknown; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
}

function joinPath(prefix: string, path: string): string {
  const joined = `${prefix}/${path}`.replace(/\/+/g, "/");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

function discover(stack: Layer[], prefix = ""): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const path = joinPath(prefix, String(layer.route.path));
      return Object.keys(layer.route.methods)
        .filter((method) => layer.route?.methods[method])
        .map((method) => `${method.toUpperCase()} ${path}`);
    }
    if (layer.handle?.stack && typeof layer.rawPath === "string") {
      return discover(layer.handle.stack, joinPath(prefix, layer.rawPath));
    }
    return [];
  });
}

describe("route policy", () => {
  it("lists every route the app serves, and only those", () => {
    const router = (app as unknown as { router: { stack: Layer[] } }).router;
    const served = new Set(discover(router.stack));
    const listed = new Set(ROUTE_POLICY.map((route) => `${route.method} ${route.path}`));
    expect(
      [...served].filter((route) => !listed.has(route)),
      "routes missing from the policy",
    ).toEqual([]);
    expect(
      [...listed].filter((route) => !served.has(route)),
      "policy routes not served",
    ).toEqual([]);
    expect(listed.size).toBe(ROUTE_POLICY.length);
  });

  it("uses only known access levels", () => {
    for (const route of ROUTE_POLICY) expect(ACCESS_LEVELS).toContain(route.access);
  });
});

describe.each(ROUTE_POLICY.map((route) => [`${route.method} ${route.path}`, route] as const))(
  "%s",
  (_name, route) => {
    let world: World;
    beforeEach(async () => {
      world = await buildWorld();
    });

    it(
      `is open only to: ${ALLOWED[route.access].join(", ")}`,
      async () => {
        const allowed = new Set(ALLOWED[route.access]);
        const ordered = [
          ...CALLERS.filter((caller) => !allowed.has(caller)),
          ...CALLERS.filter((caller) => allowed.has(caller)),
        ];
        for (const caller of ordered) {
          const res = await call(route, fill(route, world), world.headers[caller]);
          const code = res.status >= 400 ? errorOf(res)?.code : undefined;
          expect(res.status, `${caller} got a server error`).toBeLessThan(500);
          if (route.access === "public") continue;
          if (caller === "anonymous") expect(res.status, "anonymous").toBe(401);
          if (caller === "outsider" && route.access.startsWith("project_")) {
            expect(res.status, "outsider must not learn the project exists").toBe(404);
          }
          if (allowed.has(caller)) {
            expect(
              deniedAs(res.status, code),
              `${caller} should pass, got ${res.status} ${code}`,
            ).toBe(false);
          } else {
            expect(
              deniedAs(res.status, code),
              `${caller} should be refused, got ${res.status}`,
            ).toBe(true);
          }
        }
      },
      WORLD_TIMEOUT_MS,
    );
  },
);

describe("demo sessions stay inside the demo project", () => {
  it("cannot read or change a real project's issue through demo routes", async () => {
    const world = await buildWorld();
    const realIssue = world.params.issueId;
    for (const [method, path] of [
      ["get", `/v1/demo/issues/${realIssue}`],
      ["get", `/v1/demo/issues/${realIssue}/similar`],
      ["get", `/v1/demo/issues/${realIssue}/explain`],
      ["patch", `/v1/demo/issues/${realIssue}`],
      ["post", `/v1/demo/issues/${realIssue}/notes`],
    ] as const) {
      const req = request(app)[method](path).set(world.headers.demo);
      const body = method === "patch" ? { status: "resolved" } : { body: "hi" };
      const res = method === "get" ? await req : await req.send(body);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});

describe("docs/security.md", () => {
  it("notices a route whose access changed", () => {
    const changed = ROUTE_POLICY.map((route, index) =>
      index === 0 ? { ...route, access: "site_owner" as const } : route,
    );
    expect(sameTable(renderRouteTable(), renderRouteTable(changed))).toBe(false);
    expect(sameTable("| a | b |\n|---|---|", "| a   |   b |\n| --- | --- |")).toBe(true);
  });

  it("shows the current route table", async () => {
    const { readFile } = await import("node:fs/promises");
    const doc = await readFile(new URL("../../../../docs/security.md", import.meta.url), "utf8");
    expect(sameTable(replaceRouteTable(doc), doc), "run npm run docs:routes -w apps/api").toBe(
      true,
    );
  });
});

type Scenario = (world: World) => Promise<unknown>;

async function loginCookie(email: string): Promise<string> {
  const res = await request(app).post("/v1/auth/login").send({ email, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res, "tp_rt")?.pair ?? "";
}

const project = (world: World) => `/v1/projects/${world.params.id}`;
const issue = (world: World) => `${project(world)}/issues/${world.params.issueId}`;
const demoIssue = (world: World) => `/v1/demo/issues/${world.demoIssueId}`;

const SCENARIOS: Record<string, Scenario> = {
  "auth.signup": (w) =>
    request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: w.inviteCode, email: "new@example.com", password: SEED_PASSWORD }),
  "auth.signup_refused": () =>
    request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "not-a-real-code", email: "new@example.com", password: SEED_PASSWORD }),
  "auth.login": () => loginCookie("owner@example.com"),
  "auth.login_failed": () =>
    request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@example.com", password: "wrong-password!" }),
  "auth.login_expired": () =>
    request(app)
      .post("/v1/auth/login")
      .send({ email: "expired@example.com", password: SEED_PASSWORD }),
  "auth.refresh_reuse_detected": async () => {
    const first = await loginCookie("owner@example.com");
    await request(app).post("/v1/auth/refresh").set("Cookie", first);
    return request(app).post("/v1/auth/refresh").set("Cookie", first);
  },
  "auth.logout": async () =>
    request(app)
      .post("/v1/auth/logout")
      .set("Cookie", await loginCookie("owner@example.com")),
  "ai.consent_given": async (w) => {
    await db.getRepository(User).update({ email: "member@example.com" }, { aiAllowed: true });
    return request(app).post("/v1/me/ai-consent").set(w.headers.member).send({
      adult: true,
      outsideRestrictedRegions: true,
      testDataOnly: true,
      googleMayUseData: true,
    });
  },
  "ai.consent_withdrawn": async (w) => {
    await db
      .getRepository(User)
      .update({ email: "member@example.com" }, { aiAllowed: true, aiConsentAt: new Date() });
    return request(app).delete("/v1/me/ai-consent").set(w.headers.member);
  },
  "project.created": (w) =>
    request(app).post("/v1/projects").set(w.headers.siteOwner).send({ name: "New" }),
  "project.renamed": (w) =>
    request(app).patch(project(w)).set(w.headers.siteOwner).send({ name: "Renamed" }),
  "project.deleted": (w) => request(app).delete(project(w)).set(w.headers.siteOwner),
  "api_key.created": (w) =>
    request(app)
      .post(`${project(w)}/keys`)
      .set(w.headers.siteOwner)
      .send({ name: "ci" }),
  "api_key.revoked": (w) =>
    request(app)
      .delete(`${project(w)}/keys/${w.params.keyId}`)
      .set(w.headers.siteOwner),
  "ai.explanation_generated": (w) =>
    request(app)
      .post(`${issue(w)}/explain`)
      .set(w.headers.siteOwner),
  "issue.resolved": (w) =>
    request(app).patch(issue(w)).set(w.headers.member).send({ status: "resolved" }),
  "issue.ignored": (w) =>
    request(app).patch(issue(w)).set(w.headers.member).send({ status: "ignored" }),
  "issue.reopened": async (w) => {
    await request(app).patch(issue(w)).set(w.headers.member).send({ status: "resolved" });
    return request(app).patch(issue(w)).set(w.headers.member).send({ status: "open" });
  },
  "issue.note_added": async (w) => {
    await request(app)
      .post(`${issue(w)}/notes`)
      .set(w.headers.member)
      .send({ body: "Looking at it" });
    await request(app)
      .patch(issue(w))
      .set(w.headers.member)
      .send({ status: "open", note: "Still open" });
    await request(app)
      .post(`${demoIssue(w)}/notes`)
      .set(w.headers.demo)
      .send({ body: "Demo note" });
  },
  "invite.created": (w) => request(app).post("/v1/admin/invites").set(w.headers.siteOwner).send({}),
  "invite.cancelled": (w) =>
    request(app).delete(`/v1/admin/invites/${w.params.inviteId}`).set(w.headers.siteOwner),
  "tester.ai_allowed": (w) =>
    request(app)
      .patch(`/v1/admin/testers/${w.params.userId}`)
      .set(w.headers.siteOwner)
      .send({ aiAllowed: true }),
  "tester.ai_removed": async (w) => {
    await db.getRepository(User).update({ email: "member@example.com" }, { aiAllowed: true });
    return request(app)
      .patch(`/v1/admin/testers/${w.params.userId}`)
      .set(w.headers.siteOwner)
      .send({ aiAllowed: false });
  },
  "tester.deleted": (w) =>
    request(app).delete(`/v1/admin/testers/${w.params.userId}`).set(w.headers.siteOwner),
  "switch.turned_off": (w) =>
    request(app)
      .patch("/v1/admin/switches")
      .set(w.headers.siteOwner)
      .send({ name: "tester_ai", enabled: false }),
  "switch.turned_on": async (w) => {
    await request(app)
      .patch("/v1/admin/switches")
      .set(w.headers.siteOwner)
      .send({ name: "tester_ai", enabled: false });
    return request(app)
      .patch("/v1/admin/switches")
      .set(w.headers.siteOwner)
      .send({ name: "tester_ai", enabled: true });
  },
};

const DECLARED = [...new Set(ROUTE_POLICY.flatMap((route) => route.audit ?? []))].sort();

describe("audit log coverage", () => {
  it("every changing route says what it audits, or why it does not", () => {
    for (const route of ROUTE_POLICY) {
      const name = `${route.method} ${route.path}`;
      if (route.method === "GET") {
        expect(route.audit ?? route.noAudit, name).toBeUndefined();
      } else {
        expect(Boolean(route.audit?.length) !== Boolean(route.noAudit), name).toBe(true);
      }
    }
  });

  it("has a scenario for every declared action", () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(DECLARED);
  });

  it.each(DECLARED)(
    "writes %s, with no secret in the row",
    async (action) => {
      const world = await buildWorld();
      const repo = db.getRepository(AuditLog);
      const before = await repo.countBy({ action });
      await SCENARIOS[action]!(world);
      const rows = await repo.find({ where: { action } });
      expect(rows.length, action).toBeGreaterThan(before);
      const text = JSON.stringify(await repo.find());
      for (const secret of [world.apiKey, world.inviteCode, SEED_PASSWORD, "@example.com"]) {
        expect(text.includes(secret), `audit rows contain ${secret.slice(0, 6)}...`).toBe(false);
      }
    },
    WORLD_TIMEOUT_MS,
  );
});
