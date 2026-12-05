import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { ProjectMember, type ProjectRole } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, loginToken, testApp } from "../test/helpers.js";

interface ProjectView {
  id: string;
  name: string;
  slug: string;
  kind: string;
  retentionDays: number;
  role: ProjectRole;
}

const projectOf = (res: { body: unknown }) => (res.body as { project: ProjectView }).project;
const PASSWORD = "correct-horse-battery";

let db: DataSource;
let app: ReturnType<typeof testApp>;
let rahulToken: string;
let priyaToken: string;
let zenchat: Project;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  const rahul = await createUser(db, { email: "rahul@example.com", password: PASSWORD });
  await createUser(db, {
    email: "priya@example.com",
    password: PASSWORD,
    role: "tester",
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  zenchat = await db
    .getRepository(Project)
    .save({ name: "ZenChat", slug: "zenchat", kind: "owner", createdById: rahul.id });
  await db
    .getRepository(ProjectMember)
    .save({ projectId: zenchat.id, userId: rahul.id, role: "owner" });
  rahulToken = await loginToken(app, "rahul@example.com", PASSWORD);
  priyaToken = await loginToken(app, "priya@example.com", PASSWORD);
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function giveRole(email: string, role: ProjectRole) {
  const user = await db.query<{ id: string }[]>("SELECT id FROM users WHERE email = $1", [email]);
  await db
    .getRepository(ProjectMember)
    .save({ projectId: zenchat.id, userId: user[0]?.id ?? "", role });
}

describe("every project route needs a login", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  it.each([
    ["get", "/v1/projects"],
    ["post", "/v1/projects"],
    ["get", `/v1/projects/${id}`],
    ["patch", `/v1/projects/${id}`],
    ["delete", `/v1/projects/${id}`],
    ["get", "/v1/me"],
  ] as const)("%s %s without a token is 401", async (method, path) => {
    const res = await request(app)[method](path).send({ name: "x" });
    expect(res.status).toBe(401);
  });
});

describe("creating projects", () => {
  it("makes the creator the owner and writes an audit row", async () => {
    const res = await request(app)
      .post("/v1/projects")
      .set(auth(rahulToken))
      .send({ name: "Shop Demo!" });
    expect(res.status).toBe(201);
    const project = projectOf(res);
    expect(project.role).toBe("owner");
    expect(project.kind).toBe("owner");
    expect(project.retentionDays).toBe(30);
    expect(project.slug).toMatch(/^shop-demo-[0-9a-f]{6}$/);
    expect(await db.getRepository(AuditLog).countBy({ action: "project.created" })).toBe(1);
  });

  it("lets a tester create only one project, kept for 7 days", async () => {
    const first = await request(app)
      .post("/v1/projects")
      .set(auth(priyaToken))
      .send({ name: "AgroAid" });
    expect(first.status).toBe(201);
    expect(projectOf(first).kind).toBe("tester");
    expect(projectOf(first).retentionDays).toBe(7);

    const second = await request(app)
      .post("/v1/projects")
      .set(auth(priyaToken))
      .send({ name: "Another" });
    expect(second.status).toBe(409);
  });

  it("validates the name", async () => {
    const res = await request(app).post("/v1/projects").set(auth(rahulToken)).send({ name: "x" });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
  });
});

describe("listing", () => {
  it("shows only projects the user belongs to", async () => {
    await request(app).post("/v1/projects").set(auth(priyaToken)).send({ name: "AgroAid" });
    const rahul = await request(app).get("/v1/projects").set(auth(rahulToken));
    const priya = await request(app).get("/v1/projects").set(auth(priyaToken));
    const names = (res: { body: unknown }) =>
      (res.body as { projects: ProjectView[] }).projects.map((p) => p.name);
    expect(names(rahul)).toEqual(["ZenChat"]);
    expect(names(priya)).toEqual(["AgroAid"]);
  });
});

describe("someone else's project", () => {
  it.each(["get", "patch", "delete"] as const)(
    "%s by a non-member looks like it does not exist (404)",
    async (method) => {
      const res = await request(app)
        [method](`/v1/projects/${zenchat.id}`)
        .set(auth(priyaToken))
        .send({ name: "Hacked" });
      expect(res.status).toBe(404);
      const still = await db.getRepository(Project).findOneByOrFail({ id: zenchat.id });
      expect(still.name).toBe("ZenChat");
    },
  );

  it("treats a malformed id as not found", async () => {
    const res = await request(app).get("/v1/projects/not-a-uuid").set(auth(rahulToken));
    expect(res.status).toBe(404);
  });
});

describe("role matrix on one project", () => {
  const cases: [ProjectRole, "get" | "patch" | "delete", number][] = [
    ["viewer", "get", 200],
    ["viewer", "patch", 403],
    ["viewer", "delete", 403],
    ["member", "get", 200],
    ["member", "patch", 403],
    ["member", "delete", 403],
  ];

  it.each(cases)("%s can %s → %i", async (role, method, status) => {
    await giveRole("priya@example.com", role);
    const res = await request(app)
      [method](`/v1/projects/${zenchat.id}`)
      .set(auth(priyaToken))
      .send({ name: "Renamed" });
    expect(res.status).toBe(status);
  });

  it("owner can rename", async () => {
    const res = await request(app)
      .patch(`/v1/projects/${zenchat.id}`)
      .set(auth(rahulToken))
      .send({ name: "ZenChat v2" });
    expect(res.status).toBe(200);
    expect(projectOf(res).name).toBe("ZenChat v2");
  });

  it("rename refuses unknown fields", async () => {
    const res = await request(app)
      .patch(`/v1/projects/${zenchat.id}`)
      .set(auth(rahulToken))
      .send({ name: "ZenChat", kind: "demo" });
    expect(res.status).toBe(400);
  });

  it("owner can delete, and members go with it", async () => {
    await giveRole("priya@example.com", "viewer");
    const res = await request(app).delete(`/v1/projects/${zenchat.id}`).set(auth(rahulToken));
    expect(res.status).toBe(204);
    expect(await db.getRepository(ProjectMember).countBy({ projectId: zenchat.id })).toBe(0);
    const again = await request(app).get(`/v1/projects/${zenchat.id}`).set(auth(rahulToken));
    expect(again.status).toBe(404);
  });
});
