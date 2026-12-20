import { randomUUID } from "node:crypto";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { ErrorEvent } from "../db/entities/event.js";
import { Invite } from "../db/entities/invite.js";
import { Issue } from "../db/entities/issue.js";
import { Project, type ProjectKind } from "../db/entities/project.js";
import { RefreshToken } from "../db/entities/refresh-token.js";
import { UsageCounter } from "../db/entities/usage-counter.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, silentLogger } from "../test/helpers.js";
import { RETENTION_JOB, runMaintenanceJob } from "../worker/maintenance.js";
import { AUDIT_LOG_DAYS, BATCH_SIZE, runRetention } from "./retention.js";

const DAY = 86_400_000;
const NOW = new Date("2026-12-20T03:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);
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
});

async function projectWithIssue(kind: ProjectKind, retentionDays: number) {
  const project = await db.getRepository(Project).save({
    name: `${kind} app`,
    slug: `${kind}-${randomUUID().slice(0, 8)}`,
    kind,
    retentionDays,
  });
  const issue = await db.getRepository(Issue).save({
    projectId: project.id,
    fingerprint: randomUUID().replaceAll("-", "").padEnd(64, "0"),
    title: "TypeError: boom",
    type: "TypeError",
    culprit: "app.ts",
    level: "error",
    status: "resolved",
    resolutionNote: "Fixed by checking for null",
    firstSeen: daysAgo(60),
    lastSeen: NOW,
    eventCount: 0,
  });
  return { project, issue };
}

async function addEvents(projectId: string, issueId: string, ages: number[]) {
  await db.getRepository(ErrorEvent).insert(
    ages.map((age) => ({
      projectId,
      issueId,
      eventId: randomUUID(),
      occurredAt: daysAgo(age),
      level: "error",
      message: "boom",
      stack: [{ file: "app.ts", function: "run", line: 1, inApp: true }],
      context: { cartId: "cart_1" },
    })),
  );
}

const eventsOf = (issueId: string) =>
  db.getRepository(ErrorEvent).find({ where: { issueId }, order: { occurredAt: "DESC" } });

describe("retention", () => {
  it("deletes events older than each project's retention days, but keeps the issue", async () => {
    const owner = await projectWithIssue("owner", 30);
    const tester = await projectWithIssue("tester", 7);
    await addEvents(owner.project.id, owner.issue.id, [1, 29, 31, 45]);
    await addEvents(tester.project.id, tester.issue.id, [1, 6, 8]);

    const result = await runRetention(db, NOW);

    expect(result.eventsDeleted).toBe(3);
    expect((await eventsOf(owner.issue.id)).length).toBe(2);
    expect((await eventsOf(tester.issue.id)).length).toBe(2);
    const issue = await db.getRepository(Issue).findOneByOrFail({ id: owner.issue.id });
    expect(issue.resolutionNote).toBe("Fixed by checking for null");
  });

  it("leaves the demo project to the nightly demo reset", async () => {
    const demo = await projectWithIssue("demo", 14);
    await addEvents(demo.project.id, demo.issue.id, [20, 40]);
    expect((await runRetention(db, NOW)).eventsDeleted).toBe(0);
  });

  it("keeps full details for the newest 100 events of an issue and slims the rest", async () => {
    const { project, issue } = await projectWithIssue("owner", 30);
    const ages = Array.from({ length: 105 }, (_, index) => index * 0.1);
    await addEvents(project.id, issue.id, ages);

    expect((await runRetention(db, NOW)).eventsPruned).toBe(5);

    const events = await eventsOf(issue.id);
    expect(events).toHaveLength(105);
    expect(events.slice(0, 100).every((event) => !event.pruned && event.stack)).toBe(true);
    for (const event of events.slice(100)) {
      expect(event).toMatchObject({ pruned: true, stack: null, context: null, message: "boom" });
    }
  });

  it("works through more rows than one batch", async () => {
    const { project, issue } = await projectWithIssue("tester", 7);
    await addEvents(
      project.id,
      issue.id,
      Array.from({ length: BATCH_SIZE + 7 }, () => 10),
    );
    expect((await runRetention(db, NOW)).eventsDeleted).toBe(BATCH_SIZE + 7);
  });

  it("is safe to run twice", async () => {
    const { project, issue } = await projectWithIssue("owner", 30);
    await addEvents(project.id, issue.id, [...Array.from({ length: 102 }, () => 1), 40]);
    const first = await runRetention(db, NOW);
    expect(first).toMatchObject({ eventsDeleted: 1, eventsPruned: 2 });
    expect(await runRetention(db, NOW)).toEqual({
      eventsDeleted: 0,
      eventsPruned: 0,
      refreshTokensDeleted: 0,
      invitesDeleted: 0,
      usageCountersDeleted: 0,
      auditRowsDeleted: 0,
    });
  });

  it("removes only sign-in families that have fully expired", async () => {
    const user = await createUser(db, { email: "owner@example.com", password: "x".repeat(16) });
    const token = (familyId: string, expiresAt: Date) => ({
      userId: user.id,
      familyId,
      tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      expiresAt,
    });
    const dead = randomUUID();
    const live = randomUUID();
    await db
      .getRepository(RefreshToken)
      .insert([
        token(dead, daysAgo(20)),
        token(dead, daysAgo(3)),
        token(live, daysAgo(20)),
        token(live, new Date(NOW.getTime() + DAY)),
      ]);

    expect((await runRetention(db, NOW)).refreshTokensDeleted).toBe(2);
    const left = await db.getRepository(RefreshToken).find();
    expect(left.map((row) => row.familyId)).toEqual([live, live]);
  });

  it("removes stale unused invites, old counters and old audit rows; keeps used invites", async () => {
    const user = await createUser(db, { email: "owner@example.com", password: "x".repeat(16) });
    const invite = (expiresAt: Date, usedAt: Date | null) => ({
      codeHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
      createdById: user.id,
      expiresAt,
      usedAt,
      usedById: usedAt ? user.id : null,
    });
    await db
      .getRepository(Invite)
      .insert([
        invite(daysAgo(40), null),
        invite(daysAgo(40), daysAgo(45)),
        invite(daysAgo(2), null),
      ]);
    const day = (age: number) => daysAgo(age).toISOString().slice(0, 10);
    await db.getRepository(UsageCounter).insert([
      { scope: "testers", kind: "events", day: day(40), count: 5 },
      { scope: "testers", kind: "events", day: day(1), count: 5 },
    ]);
    await db.getRepository(AuditLog).insert([{ action: "auth.login" }, { action: "auth.login" }]);
    await db.query(
      "UPDATE audit_log SET created_at = $1 WHERE ctid IN (SELECT ctid FROM audit_log LIMIT 1)",
      [daysAgo(AUDIT_LOG_DAYS + 1)],
    );

    const result = await runRetention(db, NOW);

    expect(result).toMatchObject({
      invitesDeleted: 1,
      usageCountersDeleted: 1,
      auditRowsDeleted: 1,
    });
    expect(await db.getRepository(Invite).count()).toBe(2);
    expect(await db.getRepository(UsageCounter).count()).toBe(1);
    expect(await db.getRepository(AuditLog).count()).toBe(1);
  });

  it("runs as a maintenance job", async () => {
    const { project, issue } = await projectWithIssue("tester", 7);
    await addEvents(project.id, issue.id, [30]);
    await runMaintenanceJob(db, silentLogger, RETENTION_JOB);
    expect(await eventsOf(issue.id)).toHaveLength(0);
  });
});
