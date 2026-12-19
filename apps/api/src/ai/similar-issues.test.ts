import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IssueNote } from "../db/entities/issue-note.js";
import { Issue, type IssueStatus } from "../db/entities/issue.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, loginToken, testApp } from "../test/helpers.js";
import { toVectorLiteral } from "./embed-issue.js";
import { preview, type SimilarResult } from "./similar-issues.js";

const PASSWORD = "p".repeat(16);
let db: DataSource;
let app: ReturnType<typeof testApp>;
let ownerToken: string;
let viewerToken: string;
let strangerToken: string;
let project: Project;
let otherProject: Project;

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function unit(...head: number[]): number[] {
  const vector = new Array<number>(768).fill(0);
  head.forEach((value, i) => (vector[i] = value));
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
}

let next = 0;
async function issueWith(
  projectId: string,
  title: string,
  vector: number[] | null,
  options: { model?: string; status?: IssueStatus } = {},
): Promise<Issue> {
  next += 1;
  const now = new Date();
  const issue = await db.getRepository(Issue).save({
    projectId,
    fingerprint: next.toString(16).padStart(64, "0"),
    title,
    type: "TypeError",
    culprit: "src/cart.ts",
    level: "error",
    status: options.status ?? "open",
    firstSeen: now,
    lastSeen: now,
  });
  if (vector) {
    await db.query(
      `UPDATE issues SET embedding = $1::vector, embedding_model = $2, embedded_at = now() WHERE id = $3`,
      [toVectorLiteral(vector), options.model ?? "fake-embed-1", issue.id],
    );
  }
  return issue;
}

async function similarOf(issueId: string, token = ownerToken, projectId = project.id) {
  return request(app).get(`/v1/projects/${projectId}/issues/${issueId}/similar`).set(auth(token));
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

describe("GET /v1/projects/:id/issues/:issueId/similar", () => {
  it("returns the closest issues of the same project and model, best first", async () => {
    const target = await issueWith(project.id, "cart total is NaN", unit(1, 0));
    const close = await issueWith(project.id, "cart sum is NaN", unit(1, 0.1));
    const closer = await issueWith(project.id, "cart total NaN", unit(1, 0.05));
    await issueWith(project.id, "login timeout", unit(0, 1));
    await issueWith(project.id, "not embedded yet", null);
    await issueWith(project.id, "older model", unit(1, 0), { model: "old-embed" });
    await issueWith(otherProject.id, "someone else's twin", unit(1, 0));

    for (const token of [ownerToken, viewerToken]) {
      const res = await similarOf(target.id, token);
      expect(res.status).toBe(200);
      const body = res.body as SimilarResult;
      expect(body.embedded).toBe(true);
      expect(body.similar.map((item) => item.id)).toEqual([closer.id, close.id]);
      expect(body.similar[0]!.similarity).toBeGreaterThan(body.similar[1]!.similarity);
      expect(body.similar[0]!.similarity).toBeLessThanOrEqual(1);
    }
  });

  it("drops matches under the minimum similarity and caps the list at five", async () => {
    const target = await issueWith(project.id, "target", unit(1, 0));
    for (let i = 1; i <= 7; i += 1) await issueWith(project.id, `twin ${i}`, unit(1, i * 0.01));
    await issueWith(project.id, "weak", unit(1, 1));

    const body = (await similarOf(target.id)).body as SimilarResult;
    expect(body.similar).toHaveLength(5);
    expect(body.similar.every((item) => item.similarity >= body.minSimilarity)).toBe(true);
    expect(body.similar.map((item) => item.title)).not.toContain("weak");
  });

  it("shows how a similar resolved issue was fixed", async () => {
    const target = await issueWith(project.id, "target", unit(1, 0));
    const fixed = await issueWith(project.id, "fixed twin", unit(1, 0.02), { status: "resolved" });
    await db.getRepository(IssueNote).save([
      { projectId: project.id, issueId: fixed.id, author: "member", kind: "comment", body: "hmm" },
      {
        projectId: project.id,
        issueId: fixed.id,
        author: "member",
        kind: "resolution",
        body: "Guard  against an\nempty cart before summing.",
      },
    ]);

    const [item] = ((await similarOf(target.id)).body as SimilarResult).similar;
    expect(item).toMatchObject({
      id: fixed.id,
      status: "resolved",
      resolution: "Guard against an empty cart before summing.",
    });
  });

  it("says when the issue has no embedding yet", async () => {
    const target = await issueWith(project.id, "fresh", null);
    await issueWith(project.id, "twin", unit(1, 0));

    const res = await similarOf(target.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ embedded: false, similar: [] });
  });

  it("keeps other projects and anonymous callers out", async () => {
    const target = await issueWith(project.id, "target", unit(1, 0));
    const foreign = await issueWith(otherProject.id, "foreign", unit(1, 0));

    expect((await similarOf(target.id, strangerToken)).status).toBe(404);
    expect((await similarOf(foreign.id, ownerToken)).status).toBe(404);
    expect((await similarOf(foreign.id, strangerToken, project.id)).status).toBe(404);
    expect(
      (await request(app).get(`/v1/projects/${project.id}/issues/${target.id}/similar`)).status,
    ).toBe(401);
    expect((await similarOf("not-a-uuid")).status).toBe(400);
  });
});

describe("preview", () => {
  it("flattens whitespace, trims and shortens long notes", () => {
    expect(preview(null)).toBeNull();
    expect(preview("   ")).toBeNull();
    expect(preview("a\n\n b")).toBe("a b");
    const long = preview("x".repeat(400), 10);
    expect(long).toHaveLength(10);
    expect(long?.endsWith("…")).toBe(true);
  });
});
