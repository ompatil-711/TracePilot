import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { ErrorEvent } from "./entities/event.js";
import { Issue } from "./entities/issue.js";
import { Project } from "./entities/project.js";

let db: DataSource;
let project: Project;
let other: Project;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  project = await db
    .getRepository(Project)
    .save({ name: "ZenChat", slug: "zenchat", kind: "owner" });
  other = await db.getRepository(Project).save({ name: "AgroAid", slug: "agroaid", kind: "owner" });
});

const now = new Date();
const issueFor = (projectId: string, fingerprint = "a".repeat(64)) =>
  db.getRepository(Issue).save({
    projectId,
    fingerprint,
    title: "TypeError: boom",
    type: "TypeError",
    culprit: null,
    level: "error",
    firstSeen: now,
    lastSeen: now,
  });

const EVENT_ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";

function insertEvent(projectId: string, issueId: string, eventId = EVENT_ID) {
  return db.query<{ id: string }[]>(
    `INSERT INTO events (project_id, issue_id, event_id, occurred_at, level, message)
     VALUES ($1, $2, $3, now(), 'error', 'boom')
     ON CONFLICT (project_id, event_id) DO NOTHING
     RETURNING id`,
    [projectId, issueId, eventId],
  );
}

describe("issues table", () => {
  it("starts open with zero events", async () => {
    const issue = await issueFor(project.id);
    const stored = await db.getRepository(Issue).findOneByOrFail({ id: issue.id });
    expect(stored.status).toBe("open");
    expect(stored.eventCount).toBe(0);
    expect(stored.reopenedCount).toBe(0);
  });

  it("allows one issue per fingerprint per project", async () => {
    await issueFor(project.id);
    await expect(issueFor(project.id)).rejects.toThrow(/issues_project_id_fingerprint_key/);
    await expect(issueFor(other.id)).resolves.toBeDefined();
  });

  it("refuses an unknown status", async () => {
    const issue = await issueFor(project.id);
    await expect(
      db.query("UPDATE issues SET status = 'closed' WHERE id = $1", [issue.id]),
    ).rejects.toThrow(/issues_status_check/);
  });
});

describe("events table", () => {
  it("stores an event id only once per project (ON CONFLICT DO NOTHING)", async () => {
    const issue = await issueFor(project.id);
    expect(await insertEvent(project.id, issue.id)).toHaveLength(1);
    expect(await insertEvent(project.id, issue.id)).toHaveLength(0);
    expect(await db.getRepository(ErrorEvent).countBy({ projectId: project.id })).toBe(1);
  });

  it("lets two projects use the same event id", async () => {
    const mine = await issueFor(project.id);
    const theirs = await issueFor(other.id);
    expect(await insertEvent(project.id, mine.id)).toHaveLength(1);
    expect(await insertEvent(other.id, theirs.id)).toHaveLength(1);
  });

  it("goes away with its project", async () => {
    const issue = await issueFor(project.id);
    await insertEvent(project.id, issue.id);
    await db.getRepository(Project).delete({ id: project.id });
    expect(await db.getRepository(Issue).count()).toBe(0);
    expect(await db.getRepository(ErrorEvent).count()).toBe(0);
  });
});
