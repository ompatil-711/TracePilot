import { randomUUID } from "node:crypto";
import {
  AiError,
  DATA_CLOSE,
  DATA_OPEN,
  FakeLlmProvider,
  type GenerateRequest,
} from "@tracepilot/ai";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AiExplanation } from "../db/entities/ai-explanation.js";
import { ErrorEvent } from "../db/entities/event.js";
import { IssueNote } from "../db/entities/issue-note.js";
import { Issue } from "../db/entities/issue.js";
import { ProjectMember, type ProjectRole } from "../db/entities/project-member.js";
import { Project, type ProjectKind } from "../db/entities/project.js";
import { User } from "../db/entities/user.js";
import { utcDay } from "../ingest/counters.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, loginToken, testApp } from "../test/helpers.js";
import { AI_LIMITS } from "./ai-limits.js";
import { toVectorLiteral } from "./embed-issue.js";
import type { ExplainState, ExplanationView } from "./explain-issue.js";

const PASSWORD = "p".repeat(16);
let db: DataSource;
let llm: FakeLlmProvider;
let respond: (request: GenerateRequest<unknown>) => unknown;
let app: ReturnType<typeof testApp>;
let offApp: ReturnType<typeof testApp>;
let project: Project;
let otherProject: Project;
const tokens: Record<string, string> = {};

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const goodAnswer = (citations: { ref: string; why: string }[] = []) => ({
  summary: "The cart object is undefined when the total is computed.",
  likelyCause: "sumCart runs before the cart has loaded.",
  suggestedFixes: ["Return 0 when the cart is empty.", "Await the cart before summing."],
  confidence: "medium",
  citations,
});

function unit(...head: number[]): number[] {
  const vector = new Array<number>(768).fill(0);
  head.forEach((value, i) => (vector[i] = value));
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
}

let next = 0;
async function issueWith(projectId: string, title: string, vector: number[] | null) {
  next += 1;
  const now = new Date();
  const issue = await db.getRepository(Issue).save({
    projectId,
    fingerprint: next.toString(16).padStart(64, "0"),
    title,
    type: "TypeError",
    culprit: "src/cart.ts",
    level: "error",
    firstSeen: now,
    lastSeen: now,
    eventCount: 1,
  });
  if (vector) {
    await db.query(
      `UPDATE issues SET embedding = $1::vector, embedding_model = 'fake-embed-1', embedded_at = now() WHERE id = $2`,
      [toVectorLiteral(vector), issue.id],
    );
  }
  return issue;
}

async function addEvent(issue: Issue, message: string) {
  await db.getRepository(ErrorEvent).insert({
    projectId: issue.projectId,
    issueId: issue.id,
    eventId: randomUUID(),
    occurredAt: new Date(),
    level: "error",
    message,
    stack: [{ file: "src/cart.ts", function: "sumCart", line: 42, inApp: true }],
    tags: {},
  });
}

async function userIn(
  email: string,
  projectId: string | null,
  role: ProjectRole,
  options: { tester?: { allowed: boolean; consent: boolean } } = {},
) {
  const user = await createUser(db, {
    email,
    password: PASSWORD,
    role: options.tester ? "tester" : "owner",
    expiresAt: options.tester ? new Date(Date.now() + 86_400_000) : null,
  });
  if (options.tester) {
    await db.getRepository(User).update(user.id, {
      aiAllowed: options.tester.allowed,
      aiConsentAt: options.tester.consent ? new Date() : null,
    });
  }
  if (projectId) await db.getRepository(ProjectMember).save({ projectId, userId: user.id, role });
  tokens[email] = await loginToken(app, email, PASSWORD);
  return user;
}

async function projectOf(kind: ProjectKind, createdById: string | null) {
  next += 1;
  return db.getRepository(Project).save({ name: `P${next}`, slug: `p-${next}`, kind, createdById });
}

const explain = (issueId: string, token: string, projectId = project.id, target = app) =>
  request(target).post(`/v1/projects/${projectId}/issues/${issueId}/explain`).set(auth(token));

const state = (issueId: string, token: string, projectId = project.id, target = app) =>
  request(target).get(`/v1/projects/${projectId}/issues/${issueId}/explain`).set(auth(token));

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  llm = new FakeLlmProvider((req) => respond(req));
  app = testApp(db, { llm });
  offApp = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  llm.calls.length = 0;
  respond = () => goodAnswer();
  const owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });
  project = await projectOf("owner", owner.id);
  await db
    .getRepository(ProjectMember)
    .save({ projectId: project.id, userId: owner.id, role: "owner" });
  tokens.owner = await loginToken(app, "owner@example.com", PASSWORD);
  await userIn("member@example.com", project.id, "member");
  await userIn("viewer@example.com", project.id, "viewer");
  const stranger = await userIn("stranger@example.com", null, "owner");
  otherProject = await projectOf("owner", stranger.id);
  await db
    .getRepository(ProjectMember)
    .save({ projectId: otherProject.id, userId: stranger.id, role: "owner" });
});

async function issueWithEvidence() {
  const target = await issueWith(project.id, "TypeError: cart total undefined", unit(1, 0));
  await addEvent(target, "Cannot read 'total' of undefined, user dev@example.com");
  const fixed = await issueWith(project.id, "TypeError: cart sum undefined", unit(1, 0.05));
  await db.getRepository(IssueNote).save({
    projectId: project.id,
    issueId: fixed.id,
    author: "member",
    kind: "resolution",
    body: "Guarded against an empty cart.",
  });
  await issueWith(project.id, "Login timeout", unit(0, 1));
  return { target, fixed };
}

describe("POST /explain", () => {
  it("explains with retrieved evidence, keeps only real citations and stores the answer", async () => {
    const { target, fixed } = await issueWithEvidence();
    respond = () =>
      goodAnswer([
        { ref: "E1", why: "Same crash, fixed with a guard." },
        { ref: "E4", why: "Made up." },
      ]);

    const res = await explain(target.id, tokens.owner!);
    expect(res.status).toBe(200);
    const body = res.body as {
      explanation: ExplanationView;
      cached: boolean;
      droppedCitations: number;
    };
    expect(body.cached).toBe(false);
    expect(body.droppedCitations).toBe(1);
    expect(body.explanation.explanation.citations).toEqual([
      { issueId: fixed.id, title: fixed.title, why: "Same crash, fixed with a guard." },
    ]);
    expect(body.explanation.model).toBe("fake-llm-1");

    expect(llm.calls).toHaveLength(1);
    const prompt = llm.calls[0]!.prompt;
    expect(prompt).toContain(DATA_OPEN);
    expect(prompt).toContain(DATA_CLOSE);
    expect(prompt).toContain("Guarded against an empty cart.");
    expect(prompt).not.toContain("dev@example.com");
    expect(prompt).not.toContain("Login timeout");

    const rows = await db.getRepository(AiExplanation).find();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.evidenceIssueIds).toEqual([fixed.id]);
  });

  it("answers from the cache while nothing changed, and calls again after a change", async () => {
    const { target, fixed } = await issueWithEvidence();
    await explain(target.id, tokens.owner!);
    const again = await explain(target.id, tokens["member@example.com"]!);
    expect(again.status).toBe(200);
    expect((again.body as { cached: boolean }).cached).toBe(true);
    expect(llm.calls).toHaveLength(1);

    const fresh = (await state(target.id, tokens.owner!)).body as ExplainState;
    expect(fresh).toMatchObject({ availability: "available", stale: false });

    await db
      .getRepository(IssueNote)
      .update({ issueId: fixed.id }, { body: "Guarded against an empty cart and added a test." });
    const stale = (await state(target.id, tokens.owner!)).body as ExplainState;
    expect(stale.stale).toBe(true);
    expect(stale.explanation).not.toBeNull();

    const redo = await explain(target.id, tokens.owner!);
    expect((redo.body as { cached: boolean }).cached).toBe(false);
    expect(llm.calls).toHaveLength(2);
  });

  it("works without any similar issue", async () => {
    const lonely = await issueWith(project.id, "RangeError: bad page size", null);
    const res = await explain(lonely.id, tokens.owner!);
    expect(res.status).toBe(200);
    expect(llm.calls[0]!.prompt).toContain('"pastIssues": []');
    expect((res.body as { explanation: ExplanationView }).explanation.explanation.basis).toBe(
      "generic",
    );
  });

  it("lets members and owners ask, viewers only read, and keeps others out", async () => {
    const { target } = await issueWithEvidence();
    const foreign = await issueWith(otherProject.id, "foreign", null);

    expect((await explain(target.id, tokens["viewer@example.com"]!)).status).toBe(403);
    expect((await state(target.id, tokens["viewer@example.com"]!)).status).toBe(200);
    expect((await explain(target.id, tokens["stranger@example.com"]!)).status).toBe(404);
    expect((await state(target.id, tokens["stranger@example.com"]!)).status).toBe(404);
    expect((await explain(foreign.id, tokens.owner!)).status).toBe(404);
    expect((await state(foreign.id, tokens.owner!)).status).toBe(404);
    expect(
      (await request(app).post(`/v1/projects/${project.id}/issues/${target.id}/explain`)).status,
    ).toBe(401);
    expect((await explain("not-a-uuid", tokens.owner!)).status).toBe(400);
    expect(llm.calls).toHaveLength(0);
  });

  it("refuses when AI is off on the server, but still shows saved answers", async () => {
    const { target } = await issueWithEvidence();
    await explain(target.id, tokens.owner!);

    const refused = await explain(target.id, tokens.owner!, project.id, offApp);
    expect(refused.status).toBe(403);
    expect(errorOf(refused)).toMatchObject({
      code: "AI_NOT_AVAILABLE",
      details: { availability: "off" },
    });
    const saved = (await state(target.id, tokens.owner!, project.id, offApp)).body as ExplainState;
    expect(saved.availability).toBe("off");
    expect(saved.explanation?.explanation.summary).toContain("undefined");
  });

  it("never calls the model for the demo or a tester without permission, consent or switch", async () => {
    const demo = await projectOf("demo", null);
    const demoIssue = await issueWith(demo.id, "demo error", null);
    const ownerUser = await db.getRepository(User).findOneByOrFail({ email: "owner@example.com" });
    await db
      .getRepository(ProjectMember)
      .save({ projectId: demo.id, userId: ownerUser.id, role: "owner" });
    const demoRes = await explain(demoIssue.id, tokens.owner!, demo.id);
    expect(errorOf(demoRes).details).toEqual({ availability: "demo" });

    const cases = [
      {
        email: "noperm@example.com",
        tester: { allowed: false, consent: false },
        want: "not_allowed",
      },
      {
        email: "noconsent@example.com",
        tester: { allowed: true, consent: false },
        want: "needs_consent",
      },
    ];
    for (const item of cases) {
      const user = await userIn(item.email, null, "owner", { tester: item.tester });
      const own = await projectOf("tester", user.id);
      await db
        .getRepository(ProjectMember)
        .save({ projectId: own.id, userId: user.id, role: "owner" });
      const issue = await issueWith(own.id, "tester error", null);
      const res = await explain(issue.id, tokens[item.email]!, own.id);
      expect(res.status).toBe(403);
      expect(errorOf(res).details).toEqual({ availability: item.want });
    }

    const switchedOff = testApp(db, { llm, testerAiEnabled: false });
    const allowed = await userIn("allowed@example.com", null, "owner", {
      tester: { allowed: true, consent: true },
    });
    const own = await projectOf("tester", allowed.id);
    await db
      .getRepository(ProjectMember)
      .save({ projectId: own.id, userId: allowed.id, role: "owner" });
    const issue = await issueWith(own.id, "tester error", null);
    const off = await explain(issue.id, tokens["allowed@example.com"]!, own.id, switchedOff);
    expect(errorOf(off).details).toEqual({ availability: "switched_off" });

    expect(llm.calls).toHaveLength(0);
    const on = await explain(issue.id, tokens["allowed@example.com"]!, own.id);
    expect(on.status).toBe(200);
    expect(llm.calls).toHaveLength(1);
  });

  it("stops at the daily limit without calling the model", async () => {
    const { target } = await issueWithEvidence();
    await db.query(
      `INSERT INTO usage_counters (scope, kind, day, count) VALUES ($1, 'explain', $2, $3)`,
      [`project:${project.id}`, utcDay(), AI_LIMITS.explain.perProject.owner],
    );
    const res = await explain(target.id, tokens.owner!);
    expect(res.status).toBe(429);
    expect(errorOf(res).code).toBe("AI_LIMIT");
    expect(llm.calls).toHaveLength(0);
  });

  it("turns model failures into clear errors and stores nothing", async () => {
    const { target } = await issueWithEvidence();
    respond = () => ({ summary: "only half an answer" });
    const bad = await explain(target.id, tokens.owner!);
    expect(bad.status).toBe(502);
    expect(errorOf(bad).code).toBe("AI_BAD_RESPONSE");

    respond = () => {
      throw new AiError("quota", "429 from provider");
    };
    const busy = await explain(target.id, tokens.owner!);
    expect(busy.status).toBe(503);
    expect(errorOf(busy).code).toBe("AI_BUSY");
    expect(JSON.stringify(busy.body)).not.toContain("429 from provider");

    expect(await db.getRepository(AiExplanation).count()).toBe(0);
  });

  it("limits how often one user can ask", async () => {
    const limited = testApp(db, { llm, explainPerWindow: 2 });
    const { target } = await issueWithEvidence();
    expect((await explain(target.id, tokens.owner!, project.id, limited)).status).toBe(200);
    expect((await explain(target.id, tokens.owner!, project.id, limited)).status).toBe(200);
    const third = await explain(target.id, tokens.owner!, project.id, limited);
    expect(third.status).toBe(429);
    expect(errorOf(third).code).toBe("RATE_LIMITED");
  });
});

describe("GET /explain", () => {
  it("returns nothing yet for a new issue", async () => {
    const { target } = await issueWithEvidence();
    const res = await state(target.id, tokens["viewer@example.com"]!);
    expect(res.body).toEqual({ availability: "available", explanation: null, stale: false });
  });
});
