import { randomUUID } from "node:crypto";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { ErrorEvent } from "../db/entities/event.js";
import { IssueNote } from "../db/entities/issue-note.js";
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
  timeline: number[];
  releases: string[];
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

interface ListBody {
  issues: (IssueView & { level: string; trend: number[] })[];
  nextCursor: string | null;
}

describe("GET /v1/projects/:id/issues filters, search, sort and pages", () => {
  const list = async (query: string) => {
    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues?${query}`)
      .set(auth(viewerToken));
    return {
      status: res.status,
      body: res.body as ListBody,
      code: res.status >= 400 ? errorOf(res).code : undefined,
    };
  };

  it("filters by level and by release", async () => {
    const warning = await addIssue(project.id, "slow search", 1);
    await db.getRepository(Issue).update({ id: warning.id }, { level: "warning" });
    const old = await addIssue(project.id, "old bug", 2);
    await addIssue(project.id, "new bug", 3);
    await addEvents(old, 1);
    await db.getRepository(ErrorEvent).update({ issueId: old.id }, { release: "1.4.1" });

    expect((await list("level=warning")).body.issues.map((i) => i.title)).toEqual(["slow search"]);
    expect((await list("release=1.4.1")).body.issues.map((i) => i.title)).toEqual(["old bug"]);
    expect((await list("level=fatal")).status).toBe(400);
  });

  it("searches title, type and culprit, with wildcards taken literally", async () => {
    await addIssue(project.id, "Coupon 100% off failed", 1);
    await addIssue(project.id, "Coupon 100 off failed", 2);
    await addIssue(project.id, "Payment timed out", 3);

    expect((await list("q=coupon")).body.issues).toHaveLength(2);
    expect((await list(`q=${encodeURIComponent("100%")}`)).body.issues.map((i) => i.title)).toEqual(
      ["Coupon 100% off failed"],
    );
    expect((await list("q=checkout.ts")).body.issues).toHaveLength(3);
    expect((await list("q=")).body.issues).toHaveLength(3);
    expect((await list(`q=${"x".repeat(101)}`)).status).toBe(400);
  });

  it("sorts by event count and by first seen", async () => {
    const few = await addIssue(project.id, "few", 1);
    const many = await addIssue(project.id, "many", 2);
    await db.getRepository(Issue).update({ id: few.id }, { eventCount: 2 });
    await db.getRepository(Issue).update({ id: many.id }, { eventCount: 50 });

    expect((await list("sort=events")).body.issues.map((i) => i.title)).toEqual(["many", "few"]);
    expect((await list("sort=first_seen")).body.issues.map((i) => i.title)).toEqual([
      "few",
      "many",
    ]);
  });

  it("pages with a cursor without skipping or repeating, even on ties", async () => {
    const same = hoursAgo(1);
    for (let index = 0; index < 7; index++) {
      const issue = await addIssue(project.id, `issue ${index}`, 1);
      await db.getRepository(Issue).update({ id: issue.id }, { lastSeen: same, eventCount: 3 });
    }

    for (const sort of ["last_seen", "events"]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = `sort=${sort}&limit=3${cursor ? `&cursor=${cursor}` : ""}`;
        const { body } = await list(query);
        seen.push(...body.issues.map((issue) => issue.id));
        cursor = body.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(pages, sort).toBe(3);
      expect(new Set(seen).size, sort).toBe(7);
    }
  });

  it("rejects a bad cursor or one from another sort", async () => {
    await addIssue(project.id, "a", 1);
    await addIssue(project.id, "b", 2);
    const first = await list("limit=1");
    expect(first.body.nextCursor).toBeTruthy();

    const wrongSort = await list(`sort=events&cursor=${first.body.nextCursor ?? ""}`);
    expect(wrongSort.status).toBe(400);
    expect(wrongSort.code).toBe("INVALID_CURSOR");
    expect((await list("cursor=garbage")).code).toBe("INVALID_CURSOR");
  });

  it("adds a 14-day trend to each issue, today last", async () => {
    const issue = await addIssue(project.id, "trending", 1);
    await addEvents(issue, 3);
    const old = { projectId: project.id, issueId: issue.id, level: "error", message: "old" };
    await db.getRepository(ErrorEvent).insert([
      { ...old, eventId: randomUUID(), occurredAt: hoursAgo(24 * 3 + 2) },
      { ...old, eventId: randomUUID(), occurredAt: hoursAgo(24 * 20) },
    ]);

    const [row] = (await list("")).body.issues;
    expect(row?.trend).toHaveLength(14);
    expect(row?.trend[13]).toBe(3);
    expect(row?.trend[10]).toBe(1);
    expect(row?.trend.reduce((sum, count) => sum + count, 0)).toBe(4);
  });
});

describe("issue detail timeline and releases", () => {
  it("returns a 14-day timeline and the releases it was seen in, newest first", async () => {
    const issue = await addIssue(project.id, "timeline", 1);
    await addEvents(issue, 2);
    const base = { projectId: project.id, issueId: issue.id, level: "error", message: "x" };
    await db.getRepository(ErrorEvent).insert([
      { ...base, eventId: randomUUID(), occurredAt: hoursAgo(24 * 5), release: "1.4.1" },
      { ...base, eventId: randomUUID(), occurredAt: hoursAgo(3), release: "1.4.2" },
    ]);

    const res = await request(app)
      .get(`/v1/projects/${project.id}/issues/${issue.id}`)
      .set(auth(viewerToken));
    const body = res.body as DetailBody;
    expect(body.timeline).toHaveLength(14);
    expect(body.timeline[13]).toBe(3);
    expect(body.timeline[8]).toBe(1);
    expect(body.releases).toEqual(["1.4.2", "1.4.1"]);
  });
});

interface StatsBody {
  daily: { error: number; warning: number; info: number }[];
  totals: Record<string, number>;
  releases: { release: string; events: number; lastSeen: string }[];
}

describe("GET /v1/projects/:id/stats", () => {
  it("counts events per day by level, issue totals and releases", async () => {
    const open = await addIssue(project.id, "open", 1);
    await addIssue(project.id, "done", 30 * 24, "resolved");
    await addIssue(project.id, "muted", 2, "ignored");
    const base = { projectId: project.id, issueId: open.id, message: "x" };
    await db.getRepository(ErrorEvent).insert([
      { ...base, eventId: randomUUID(), level: "error", occurredAt: hoursAgo(1), release: "2.0.0" },
      { ...base, eventId: randomUUID(), level: "error", occurredAt: hoursAgo(2), release: "2.0.0" },
      { ...base, eventId: randomUUID(), level: "warning", occurredAt: hoursAgo(26) },
      { ...base, eventId: randomUUID(), level: "info", occurredAt: hoursAgo(24 * 6 + 1) },
      {
        ...base,
        eventId: randomUUID(),
        level: "error",
        occurredAt: hoursAgo(24 * 9),
        release: "1.0.0",
      },
    ]);
    await addIssue(otherProject.id, "not mine", 1);

    const res = await request(app).get(`/v1/projects/${project.id}/stats`).set(auth(viewerToken));
    expect(res.status).toBe(200);
    const body = res.body as StatsBody;
    expect(body.daily).toHaveLength(7);
    expect(body.daily[6]).toEqual({ error: 2, warning: 0, info: 0 });
    expect(body.daily[5]).toEqual({ error: 0, warning: 1, info: 0 });
    expect(body.daily[0]).toEqual({ error: 0, warning: 0, info: 1 });
    expect(body.totals).toEqual({
      openIssues: 1,
      resolvedIssues: 1,
      ignoredIssues: 1,
      newIssues7d: 2,
      events24h: 2,
      events7d: 4,
    });
    expect(body.releases.map((r) => [r.release, r.events])).toEqual([
      ["2.0.0", 2],
      ["1.0.0", 1],
    ]);
  });

  it("returns zeros for an empty project", async () => {
    const res = await request(app).get(`/v1/projects/${project.id}/stats`).set(auth(ownerToken));
    const body = res.body as StatsBody;
    expect(body.daily.every((day) => day.error + day.warning + day.info === 0)).toBe(true);
    expect(body.totals.events7d).toBe(0);
    expect(body.releases).toEqual([]);
  });

  it("denies non-members and anonymous callers", async () => {
    const stranger = await request(app)
      .get(`/v1/projects/${project.id}/stats`)
      .set(auth(strangerToken));
    expect(stranger.status).toBe(404);
    expect((await request(app).get(`/v1/projects/${project.id}/stats`)).status).toBe(401);
  });
});

interface NoteView {
  id: string;
  kind: string;
  body: string;
  author: string;
  mine: boolean;
}

describe("issue status changes and notes", () => {
  const patch = (issueId: string, token: string, body: unknown) =>
    request(app)
      .patch(`/v1/projects/${project.id}/issues/${issueId}`)
      .set(auth(token))
      .send(body as object);
  const note = (issueId: string, token: string, body: unknown) =>
    request(app)
      .post(`/v1/projects/${project.id}/issues/${issueId}/notes`)
      .set(auth(token))
      .send(body as object);
  const audits = (action: string) => db.getRepository(AuditLog).findBy({ action });

  async function memberToken(): Promise<string> {
    const member = await createUser(db, { email: "member@example.com", password: PASSWORD });
    await db
      .getRepository(ProjectMember)
      .save({ projectId: project.id, userId: member.id, role: "member" });
    return loginToken(app, "member@example.com", PASSWORD);
  }

  it("lets a member resolve with a note, and records it once", async () => {
    const issue = await addIssue(project.id, "checkout broke", 1);
    const token = await memberToken();

    const res = await patch(issue.id, token, { status: "resolved", note: "Fixed the coupon read" });
    expect(res.status).toBe(200);
    expect(
      (res.body as { issue: { status: string; resolvedAt: string | null } }).issue,
    ).toMatchObject({ status: "resolved" });
    const stored = await db.getRepository(Issue).findOneByOrFail({ id: issue.id });
    expect(stored.resolvedAt).not.toBeNull();
    expect(stored.resolutionNote).toBe("Fixed the coupon read");
    expect(await db.getRepository(IssueNote).findBy({ issueId: issue.id })).toMatchObject([
      { kind: "resolution", author: "member" },
    ]);
    expect(await audits("issue.resolved")).toHaveLength(1);

    expect((await patch(issue.id, token, { status: "resolved" })).status).toBe(200);
    expect(await audits("issue.resolved")).toHaveLength(1);
  });

  it("reopens and ignores, and clears the resolve time", async () => {
    const issue = await addIssue(project.id, "flaky", 1, "resolved");
    await db.getRepository(Issue).update({ id: issue.id }, { resolvedAt: hoursAgo(1) });

    expect((await patch(issue.id, ownerToken, { status: "open" })).status).toBe(200);
    const reopened = await db.getRepository(Issue).findOneByOrFail({ id: issue.id });
    expect(reopened).toMatchObject({ status: "open", resolvedAt: null, reopenedCount: 0 });
    expect(await audits("issue.reopened")).toHaveLength(1);

    expect((await patch(issue.id, ownerToken, { status: "ignored" })).status).toBe(200);
    expect(await audits("issue.ignored")).toHaveLength(1);
  });

  it("stops viewers, strangers and anonymous callers from changing anything", async () => {
    const issue = await addIssue(project.id, "locked", 1);
    expect((await patch(issue.id, viewerToken, { status: "resolved" })).status).toBe(403);
    expect((await note(issue.id, viewerToken, { body: "hi" })).status).toBe(403);
    expect((await patch(issue.id, strangerToken, { status: "resolved" })).status).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/v1/projects/${project.id}/issues/${issue.id}`)
          .send({ status: "resolved" })
      ).status,
    ).toBe(401);
    expect((await db.getRepository(Issue).findOneByOrFail({ id: issue.id })).status).toBe("open");
  });

  it("never touches an issue from another project", async () => {
    const foreign = await addIssue(otherProject.id, "theirs", 1);
    expect((await patch(foreign.id, ownerToken, { status: "resolved" })).status).toBe(404);
    expect((await note(foreign.id, ownerToken, { body: "hi" })).status).toBe(404);
    expect((await db.getRepository(Issue).findOneByOrFail({ id: foreign.id })).status).toBe("open");
  });

  it("validates status and note bodies", async () => {
    const issue = await addIssue(project.id, "strict", 1);
    for (const body of [
      { status: "deleted" },
      { status: "resolved", note: "" },
      { status: "resolved", extra: true },
      {},
    ]) {
      expect((await patch(issue.id, ownerToken, body)).status, JSON.stringify(body)).toBe(400);
    }
    for (const body of [{ body: "   " }, { body: "x".repeat(2001) }, { body: "bell\u0007" }, {}]) {
      expect((await note(issue.id, ownerToken, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("adds notes as plain text and shows them in the detail, oldest first", async () => {
    const issue = await addIssue(project.id, "talk", 1);
    const first = await note(issue.id, ownerToken, { body: "  <b>looking</b>\nline two  " });
    expect(first.status).toBe(201);
    expect((first.body as { note: NoteView }).note).toMatchObject({
      body: "<b>looking</b>\nline two",
      mine: true,
      kind: "comment",
    });
    await note(issue.id, ownerToken, { body: "second" });
    expect(await audits("issue.note_added")).toHaveLength(2);

    const asViewer = await request(app)
      .get(`/v1/projects/${project.id}/issues/${issue.id}`)
      .set(auth(viewerToken));
    const notes = (asViewer.body as { notes: NoteView[] }).notes;
    expect(notes.map((n) => [n.body, n.mine])).toEqual([
      ["<b>looking</b>\nline two", false],
      ["second", false],
    ]);
  });
});
