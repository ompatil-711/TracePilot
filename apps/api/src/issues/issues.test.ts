import { randomUUID } from "node:crypto";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ErrorEvent } from "../db/entities/event.js";
import { Issue, type IssueStatus } from "../db/entities/issue.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, loginToken, testApp } from "../test/helpers.js";

interface IssueView {
  id: string;
  title: string;
  status: string;
  eventCount: number;
  lastSeen: string;
}

interface DetailBody {
  issue: IssueView;
  latestEvent: { message: string; stack: { file: string }[]; tags: Record<string, string> } | null;
  recentEvents: { id: string; occurredAt: string }[];
}

const PASSWORD = "p".repeat(16);
let db: DataSource;
let app: ReturnType<typeof testApp>;
let ownerToken: string;
let viewerToken: string;
let strangerToken: string;
let project: Project;
let otherProject: Project;

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

async function addIssue(
  projectId: string,
  title: string,
  lastSeenHoursAgo: number,
  status: IssueStatus = "open",
): Promise<Issue> {
  return db.getRepository(Issue).save({
    projectId,
    fingerprint: randomUUID().replace(/-/g, "").padEnd(64, "0"),
    title,
    type: "TypeError",
    culprit: "src/checkout.ts",
    level: "error",
    status,
    firstSeen: hoursAgo(lastSeenHoursAgo + 1),
    lastSeen: hoursAgo(lastSeenHoursAgo),
    eventCount: 1,
  });
}

async function addEvents(issue: Issue, count: number) {
  const rows = Array.from({ length: count }, (_, index) => ({
    projectId: issue.projectId,
    issueId: issue.id,
    eventId: randomUUID(),
    occurredAt: hoursAgo(count - index),
    level: "error",
    message: `failure number ${index}`,
    stack: [{ file: "src/checkout.ts", function: "applyCoupon", line: 10, inApp: true }],
    tags: { route: "POST /checkout" },
  }));
  await db.getRepository(ErrorEvent).insert(rows);
}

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
  const owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });
  const viewer = await createUser(db, { email: "viewer@example.com", password: PASSWORD });
  const stranger = await createUser(db, { email: "stranger@example.com", password: PASSWORD });
  project = await db
    .getRepository(Project)
    .save({ name: "Shop", slug: "shop", kind: "owner", createdById: owner.id });
  otherProject = await db
    .getRepository(Project)
    .save({ name: "Other", slug: "other", kind: "owner", createdById: stranger.id });
  await db.getRepository(ProjectMember).save([
    { projectId: project.id, userId: owner.id, role: "owner" },
    { projectId: project.id, userId: viewer.id, role: "viewer" },
    { projectId: otherProject.id, userId: stranger.id, role: "owner" },
  ]);
  ownerToken = await loginToken(app, "owner@example.com", PASSWORD);
  viewerToken = await loginToken(app, "viewer@example.com", PASSWORD);
  strangerToken = await loginToken(app, "stranger@example.com", PASSWORD);
});

describe("GET /v1/projects/:id/issues", () => {
  it("lists issues newest first for owners and viewers", async () => {
    await addIssue(project.id, "old", 5);
    await addIssue(project.id, "new", 1);
    await addIssue(otherProject.id, "not mine", 0);

    for (const token of [ownerToken, viewerToken]) {
      const res = await request(app).get(`/v1/projects/${project.id}/issues`).set(auth(token));
      expect(res.status).toBe(200);
      const titles = (res.body as { issues: IssueView[] }).issues.map((issue) => issue.title);
      expect(titles).toEqual(["new", "old"]);
    }
  });

  it("filters by status and caps the limit", async () => {
    await addIssue(project.id, "open one", 1);
    await addIssue(project.id, "fixed one", 2, "resolved");

    const resolved = await request(app)
      .get(`/v1/projects/${project.id}/issues?status=resolved`)
      .set(auth(ownerToken));
    expect((resolved.body as { issues: IssueView[] }).issues.map((i) => i.title)).toEqual([
      "fixed one",
    ]);

    const limited = await request(app)
      .get(`/v1/projects/${project.id}/issues?limit=1`)
      .set(auth(ownerToken));
    expect((limited.body as { issues: IssueView[] }).issues).toHaveLength(1);

    for (const bad of ["status=deleted", "limit=500", "limit=0", "sort=title"]) {
      const res = await request(app)
        .get(`/v1/projects/${project.id}/issues?${bad}`)
        .set(auth(ownerToken));
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe("VALIDATION_ERROR");
    }
  });

  it("denies people who are not members, and anonymous callers", async () => {
    const stranger = await request(app)
      .get(`/v1/projects/${project.id}/issues`)
      .set(auth(strangerToken));
    expect(stranger.status).toBe(404);

    const anonymous = await request(app).get(`/v1/projects/${project.id}/issues`);
    expect(anonymous.status).toBe(401);
  });
});

describe("GET /v1/projects/:id/issues/:issueId", () => {
  it("returns the issue, its latest event and up to ten recent events", async () => {
    const issue = await addIssue(project.id, "checkout broke", 1);
    await addEvents(issue, 12);

    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues/${issue.id}`)
      .set(auth(viewerToken));
    expect(res.status).toBe(200);
    const body = res.body as DetailBody;
    expect(body.issue.title).toBe("checkout broke");
    expect(body.latestEvent?.message).toBe("failure number 11");
    expect(body.latestEvent?.stack[0]?.file).toBe("src/checkout.ts");
    expect(body.latestEvent?.tags).toEqual({ route: "POST /checkout" });
    expect(body.recentEvents).toHaveLength(10);
    const times = body.recentEvents.map((event) => event.occurredAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("returns a null latest event for an issue whose events were removed", async () => {
    const issue = await addIssue(project.id, "empty", 1);
    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues/${issue.id}`)
      .set(auth(ownerToken));
    expect((res.body as DetailBody).latestEvent).toBeNull();
    expect((res.body as DetailBody).recentEvents).toEqual([]);
  });

  it("never shows an issue from another project", async () => {
    const foreign = await addIssue(otherProject.id, "secret", 1);
    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues/${foreign.id}`)
      .set(auth(ownerToken));
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe("NOT_FOUND");
  });

  it("rejects an issue id that is not a uuid", async () => {
    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues/not-a-uuid`)
      .set(auth(ownerToken));
    expect(res.status).toBe(400);
  });
});
