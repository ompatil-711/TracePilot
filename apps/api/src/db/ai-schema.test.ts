import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { AiExplanation } from "./entities/ai-explanation.js";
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
  project = await db.getRepository(Project).save({ name: "Shop", slug: "shop", kind: "owner" });
  other = await db.getRepository(Project).save({ name: "Other", slug: "other", kind: "owner" });
});

function unit(...head: number[]): number[] {
  const vector = new Array<number>(768).fill(0);
  head.forEach((value, i) => (vector[i] = value));
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
}

const now = new Date();
let next = 0;
async function issueWith(projectId: string, vector: number[] | null) {
  next += 1;
  const issue = await db.getRepository(Issue).save({
    projectId,
    fingerprint: next.toString(16).padStart(64, "0"),
    title: `Error ${next}`,
    type: "Error",
    culprit: null,
    level: "error",
    firstSeen: now,
    lastSeen: now,
  });
  if (vector) {
    await db.query(
      `UPDATE issues SET embedding = $1::vector, embedding_model = 'fake-embed-1', embedded_at = now() WHERE id = $2`,
      [`[${vector.join(",")}]`, issue.id],
    );
  }
  return issue;
}

describe("AI columns", () => {
  it("finds the nearest issues in the same project only, by cosine distance", async () => {
    const target = await issueWith(project.id, unit(1, 0));
    const near = await issueWith(project.id, unit(0.9, 0.1));
    const far = await issueWith(project.id, unit(0, 1));
    await issueWith(project.id, null);
    await issueWith(other.id, unit(1, 0));

    const rows = await db.query<{ id: string; similarity: number }[]>(
      `SELECT i.id, 1 - (i.embedding <=> t.embedding) AS similarity
         FROM issues i, issues t
        WHERE t.id = $1 AND i.project_id = t.project_id AND i.id <> t.id
          AND i.embedding IS NOT NULL AND i.embedding_model = t.embedding_model
        ORDER BY i.embedding <=> t.embedding
        LIMIT 5`,
      [target.id],
    );

    expect(rows.map((row) => row.id)).toEqual([near.id, far.id]);
    expect(Number(rows[0]!.similarity)).toBeGreaterThan(0.9);
  });

  it("refuses a vector of the wrong size and a vector without its model name", async () => {
    const issue = await issueWith(project.id, null);
    await expect(
      db.query(
        `UPDATE issues SET embedding = '[1,2,3]'::vector, embedding_model = 'x' WHERE id = $1`,
        [issue.id],
      ),
    ).rejects.toThrow(/dimensions/);
    await expect(
      db.query(`UPDATE issues SET embedding = $1::vector WHERE id = $2`, [
        `[${unit(1).join(",")}]`,
        issue.id,
      ]),
    ).rejects.toThrow(/issues_embedding_model_check/);
  });

  it("keeps one cached explanation per issue and input, and deletes it with the issue", async () => {
    const issue = await issueWith(project.id, null);
    const repo = db.getRepository(AiExplanation);
    const row = {
      projectId: project.id,
      issueId: issue.id,
      model: "fake-llm-1",
      promptVersion: "explain-v1",
      inputHash: "f".repeat(64),
      response: { summary: "x" },
      evidenceIssueIds: [],
    };
    await repo.save(row);
    await expect(repo.insert(row)).rejects.toThrow(/duplicate key/);

    await db.getRepository(Issue).delete(issue.id);
    expect(await repo.count()).toBe(0);
  });
});
