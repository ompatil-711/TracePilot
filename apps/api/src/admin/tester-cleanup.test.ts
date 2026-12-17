import { randomUUID } from "node:crypto";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApiKey } from "../db/entities/api-key.js";
import { AuditLog } from "../db/entities/audit-log.js";
import { ErrorEvent } from "../db/entities/event.js";
import { Issue } from "../db/entities/issue.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { RefreshToken } from "../db/entities/refresh-token.js";
import { User } from "../db/entities/user.js";
import { utcDay } from "../ingest/counters.js";
import { generateApiKey } from "../keys/api-key-format.js";
import { runMaintenanceJob, TESTER_CLEANUP_JOB } from "../worker/maintenance.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, loginToken, silentLogger, testApp } from "../test/helpers.js";
import { deleteExpiredTesters } from "./tester-cleanup.js";

const PASSWORD = "a-long-enough-password";
const DAY = 86_400_000;
let db: DataSource;
let app: ReturnType<typeof testApp>;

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
});

async function testerWithData(email: string, expiresAt: Date) {
  const user = await createUser(db, { email, password: PASSWORD, role: "tester", expiresAt });
  const project = await db.getRepository(Project).save({
    name: `App ${email}`,
    slug: `app-${randomUUID().slice(0, 8)}`,
    kind: "tester",
    retentionDays: 7,
    createdById: user.id,
  });
  await db
    .getRepository(ProjectMember)
    .save({ projectId: project.id, userId: user.id, role: "owner" });
  const key = generateApiKey();
  await db.getRepository(ApiKey).save({
    projectId: project.id,
    name: "k",
    prefix: key.prefix,
    keyHash: key.hash,
    lastUsedAt: null,
    revokedAt: null,
  });
  const now = new Date();
  const issue = await db.getRepository(Issue).save({
    projectId: project.id,
    fingerprint: randomUUID(),
    title: "TypeError: boom",
    type: "TypeError",
    culprit: "app.ts",
    level: "error",
    status: "open",
    firstSeen: now,
    lastSeen: now,
    eventCount: 1,
  });
  await db.getRepository(ErrorEvent).save({
    projectId: project.id,
    issueId: issue.id,
    eventId: randomUUID(),
    occurredAt: now,
    level: "error",
    type: "TypeError",
    message: "boom",
    stack: [],
    context: {},
  });
  await db.query(
    "INSERT INTO usage_counters (scope, kind, day, count) VALUES ($1, 'events', $2, 1)",
    [`project:${project.id}`, utcDay()],
  );
  await db.getRepository(RefreshToken).save({
    userId: user.id,
    familyId: randomUUID(),
    tokenHash: randomUUID().replace(/-/g, ""),
    expiresAt: new Date(Date.now() + DAY),
    revokedAt: null,
    replacedById: null,
    userAgent: null,
  });
  return { user, project };
}

async function counts(projectId: string, userId: string) {
  const counters: unknown[] = await db.query("SELECT 1 FROM usage_counters WHERE scope = $1", [
    `project:${projectId}`,
  ]);
  return {
    user: await db.getRepository(User).countBy({ id: userId }),
    project: await db.getRepository(Project).countBy({ id: projectId }),
    keys: await db.getRepository(ApiKey).countBy({ projectId }),
    issues: await db.getRepository(Issue).countBy({ projectId }),
    events: await db.getRepository(ErrorEvent).countBy({ projectId }),
    tokens: await db.getRepository(RefreshToken).countBy({ userId }),
    counters: counters.length,
  };
}

const gone = { user: 0, project: 0, keys: 0, issues: 0, events: 0, tokens: 0, counters: 0 };
const kept = { user: 1, project: 1, keys: 1, issues: 1, events: 1, tokens: 1, counters: 1 };

describe("deleting expired testers", () => {
  it("deletes an expired tester with all their data, and keeps everyone else", async () => {
    const old = await testerWithData("old@example.com", new Date(Date.now() - 1000));
    const active = await testerWithData("active@example.com", new Date(Date.now() + DAY));
    const owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });

    expect(await deleteExpiredTesters(db)).toBe(1);

    expect(await counts(old.project.id, old.user.id)).toEqual(gone);
    expect(await counts(active.project.id, active.user.id)).toEqual(kept);
    expect(await db.getRepository(User).countBy({ id: owner.id })).toBe(1);
    const audit = await db
      .getRepository(AuditLog)
      .findOneByOrFail({ action: "tester.expired_deleted" });
    expect(audit.targetId).toBe(old.user.id);
    expect(audit.actorId).toBeNull();
  });

  it("is safe to run twice", async () => {
    await testerWithData("old@example.com", new Date(Date.now() - 1000));
    expect(await deleteExpiredTesters(db)).toBe(1);
    expect(await deleteExpiredTesters(db)).toBe(0);
  });

  it("never deletes an owner, even one with an expiry date", async () => {
    await createUser(db, {
      email: "owner@example.com",
      password: PASSWORD,
      expiresAt: new Date(Date.now() - 1000),
    });
    expect(await deleteExpiredTesters(db)).toBe(0);
    expect(await db.getRepository(User).countBy({ email: "owner@example.com" })).toBe(1);
  });

  it("runs as the hourly maintenance job", async () => {
    const old = await testerWithData("old@example.com", new Date(Date.now() - 1000));
    await runMaintenanceJob(db, silentLogger, TESTER_CLEANUP_JOB);
    expect(await counts(old.project.id, old.user.id)).toEqual(gone);
  });
});

describe("DELETE /v1/admin/testers/:userId", () => {
  it("lets the owner delete a tester early, with an audit row", async () => {
    await createUser(db, { email: "owner@example.com", password: PASSWORD });
    const token = await loginToken(app, "owner@example.com", PASSWORD);
    const { user, project } = await testerWithData("t@example.com", new Date(Date.now() + DAY));

    const res = await request(app)
      .delete(`/v1/admin/testers/${user.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(204);
    expect(await counts(project.id, user.id)).toEqual(gone);
    const audit = await db.getRepository(AuditLog).findOneByOrFail({ action: "tester.deleted" });
    expect(audit.targetId).toBe(user.id);
  });

  it("answers 404 for an unknown id or a non-tester account", async () => {
    const owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });
    const token = await loginToken(app, "owner@example.com", PASSWORD);
    for (const id of [randomUUID(), owner.id]) {
      const res = await request(app)
        .delete(`/v1/admin/testers/${id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(404);
    }
    expect(await db.getRepository(User).countBy({ id: owner.id })).toBe(1);
  });
});
