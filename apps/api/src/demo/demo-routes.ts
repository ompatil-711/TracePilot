import { getDemoExplainState } from "../ai/explain-issue.js";
import { findSimilarIssues } from "../ai/similar-issues.js";
import { Router, type CookieOptions, type RequestHandler } from "express";
import type { Redis } from "ioredis";
import type { TracePilotClient } from "tracepilot-node";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { hashIp, randomToken, sha256Hex } from "../auth/crypto.js";
import { DemoSession } from "../db/entities/demo-session.js";
import { IssueNote } from "../db/entities/issue-note.js";
import { AppError, notFound } from "../http/errors.js";
import { createLimiter } from "../http/rate-limits.js";
import { validate } from "../http/validate.js";
import { utcDay } from "../ingest/counters.js";
import {
  addNote,
  changeStatus,
  DEMO_NOTE_MAX_LENGTH,
  noteSchema,
  statusChangeSchema,
} from "../issues/issue-actions.js";
import {
  getIssueDetail,
  issueListQuery,
  issueParams,
  listIssues,
  toNoteView,
} from "../issues/issue-queries.js";
import { INGEST_LIMITS } from "../ingest/limits.js";
import { projectStats } from "../issues/stats.js";
import { findScenario, publicScenario, SCENARIOS } from "./scenarios.js";
import { DEMO_COOKIE, demoOf, requireDemoSession } from "./demo-session.js";

export interface DemoLimits {
  sessionsPerIpPerHour: number;
  triggersPerSession: number;
  triggerWindowMs: number;
  actionsPerSession: number;
  notesInDemo: number;
  sessionMinutes: number;
  eventsPerDay: number;
}

export const DEFAULT_DEMO_LIMITS: DemoLimits = {
  sessionsPerIpPerHour: 5,
  triggersPerSession: 10,
  triggerWindowMs: 10 * 60 * 1000,
  actionsPerSession: 20,
  notesInDemo: 300,
  sessionMinutes: 60,
  eventsPerDay: INGEST_LIMITS.demo.perDay,
};

export interface DemoRuntime {
  projectId: string;
  client: TracePilotClient;
}

export interface DemoDeps {
  db: DataSource;
  redis: Redis;
  ipKey: Buffer;
  isOpen: () => Promise<boolean>;
  secureCookies: boolean;
  runtime: () => DemoRuntime | undefined;
  limits?: DemoLimits;
}

const scenarioParams = z.object({ id: z.string().min(1).max(40) });
const FLUSH_WAIT_MS = 5000;

async function triggersUsed(redis: Redis, sessionId: string, windowMs: number): Promise<number> {
  const value = await redis.get(
    `tracepilot:demo-triggers:${sessionId}:${Math.floor(Date.now() / windowMs)}`,
  );
  return value ? Number(value) : 0;
}

async function useTrigger(redis: Redis, sessionId: string, limits: DemoLimits): Promise<boolean> {
  const bucket = `tracepilot:demo-triggers:${sessionId}:${Math.floor(Date.now() / limits.triggerWindowMs)}`;
  const results = await redis
    .multi()
    .incr(bucket)
    .pexpire(bucket, limits.triggerWindowMs * 2)
    .exec();
  const total = results?.[0]?.[1];
  return typeof total === "number" && total <= limits.triggersPerSession;
}

async function useAction(redis: Redis, sessionId: string, limits: DemoLimits): Promise<boolean> {
  const bucket = `tracepilot:demo-actions:${sessionId}:${Math.floor(Date.now() / limits.triggerWindowMs)}`;
  const results = await redis
    .multi()
    .incr(bucket)
    .pexpire(bucket, limits.triggerWindowMs * 2)
    .exec();
  const total = results?.[0]?.[1];
  return typeof total === "number" && total <= limits.actionsPerSession;
}

async function demoEventsToday(db: DataSource, projectId: string): Promise<number> {
  const rows: { count: number }[] = await db.query(
    "SELECT count FROM usage_counters WHERE scope = $1 AND kind = 'events' AND day = $2",
    [`project:${projectId}`, utcDay()],
  );
  return rows[0]?.count ?? 0;
}

export function demoRouter({
  db,
  redis,
  ipKey,
  isOpen,
  secureCookies,
  runtime,
  limits = DEFAULT_DEMO_LIMITS,
}: DemoDeps): Router {
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: "/v1",
  };
  const requireDemo = requireDemoSession(db, () => runtime()?.projectId);
  const sessionLimit: RequestHandler = createLimiter(60 * 60 * 1000, limits.sessionsPerIpPerHour);
  const statusBody = statusChangeSchema(DEMO_NOTE_MAX_LENGTH);
  const noteBody = noteSchema(DEMO_NOTE_MAX_LENGTH);
  const actionLimit: RequestHandler = async (req, res, next) => {
    if (!(await useAction(redis, demoOf(req).sessionId, limits))) {
      res.setHeader("Retry-After", Math.ceil(limits.triggerWindowMs / 1000));
      throw new AppError(429, "RATE_LIMITED", "Too many changes; wait a few minutes");
    }
    next();
  };
  const demoActor = (ip: string | undefined) => ({
    kind: "demo" as const,
    ipHash: hashIp(ipKey, ip),
  });

  const ensureNoteRoom = async (projectId: string) => {
    if ((await db.getRepository(IssueNote).countBy({ projectId })) >= limits.notesInDemo) {
      throw new AppError(
        429,
        "DEMO_NOTES_FULL",
        "The demo has enough notes for today; they are cleared every night",
      );
    }
  };

  router.use(async (_req, _res, next) => {
    if (!(await isOpen()))
      throw new AppError(503, "DEMO_OFF", "The demo is switched off right now");
    if (!runtime()) throw new AppError(503, "DEMO_NOT_READY", "The demo is not ready yet");
    next();
  });

  router.post("/session", sessionLimit, async (req, res) => {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + limits.sessionMinutes * 60 * 1000);
    await db.getRepository(DemoSession).insert({
      tokenHash: sha256Hex(token),
      ipHash: hashIp(ipKey, req.ip),
      expiresAt,
    });
    res.cookie(DEMO_COOKIE, token, { ...cookieOptions, expires: expiresAt });
    res.status(201).json({ projectId: runtime()?.projectId, expiresAt: expiresAt.toISOString() });
  });

  router.get("/session", requireDemo, async (req, res) => {
    const demo = demoOf(req);
    const used = await triggersUsed(redis, demo.sessionId, limits.triggerWindowMs);
    res.json({
      projectId: demo.projectId,
      expiresAt: demo.expiresAt.toISOString(),
      triggersLeft: Math.max(0, limits.triggersPerSession - used),
    });
  });

  router.delete("/session", requireDemo, async (req, res) => {
    await db.getRepository(DemoSession).delete({ id: demoOf(req).sessionId });
    res.clearCookie(DEMO_COOKIE, cookieOptions);
    res.status(204).end();
  });

  router.get("/scenarios", requireDemo, (_req, res) => {
    res.json({ scenarios: SCENARIOS.map(publicScenario) });
  });

  router.get("/stats", requireDemo, async (req, res) => {
    res.json(await projectStats(db, demoOf(req).projectId));
  });

  router.get("/issues", requireDemo, async (req, res) => {
    const query = validate(issueListQuery, req.query);
    res.json(await listIssues(db, demoOf(req).projectId, query));
  });

  router.get("/issues/:issueId", requireDemo, async (req, res) => {
    const { issueId } = validate(issueParams, req.params);
    res.json(await getIssueDetail(db, demoOf(req).projectId, issueId));
  });

  router.get("/issues/:issueId/similar", requireDemo, async (req, res) => {
    const { issueId } = validate(issueParams, req.params);
    res.json(await findSimilarIssues(db, demoOf(req).projectId, issueId));
  });

  router.get("/issues/:issueId/explain", requireDemo, async (req, res) => {
    const { issueId } = validate(issueParams, req.params);
    res.json(await getDemoExplainState(db, demoOf(req).projectId, issueId));
  });

  router.patch("/issues/:issueId", requireDemo, actionLimit, async (req, res) => {
    const { issueId } = validate(issueParams, req.params);
    const change = validate(statusBody, req.body);
    const { projectId } = demoOf(req);
    if (change.note) await ensureNoteRoom(projectId);
    const result = await changeStatus(db, projectId, issueId, demoActor(req.ip), change);
    res.json({ issue: result.issue });
  });

  router.post("/issues/:issueId/notes", requireDemo, actionLimit, async (req, res) => {
    const { issueId } = validate(issueParams, req.params);
    const { body } = validate(noteBody, req.body);
    const { projectId } = demoOf(req);
    await ensureNoteRoom(projectId);
    const note = await addNote(db, projectId, issueId, demoActor(req.ip), body);
    res.status(201).json({ note: toNoteView(note) });
  });

  router.post("/scenarios/:id/trigger", requireDemo, async (req, res) => {
    const { id } = validate(scenarioParams, req.params);
    const scenario = findScenario(id);
    if (!scenario) throw notFound("No such demo scenario");
    const demo = demoOf(req);
    const live = runtime();
    if (!live) throw new AppError(503, "DEMO_NOT_READY", "The demo is not ready yet");

    if ((await demoEventsToday(db, demo.projectId)) + scenario.events > limits.eventsPerDay) {
      throw new AppError(
        429,
        "DEMO_DAILY_LIMIT",
        "The demo has used today's event budget; please come back tomorrow",
      );
    }
    if (!(await useTrigger(redis, demo.sessionId, limits))) {
      res.setHeader("Retry-After", Math.ceil(limits.triggerWindowMs / 1000));
      throw new AppError(429, "RATE_LIMITED", "Too many test errors; wait a few minutes");
    }

    const sent = scenario.run(live.client);
    const delivered = await live.client.flush(FLUSH_WAIT_MS);
    res.status(202).json({ scenario: scenario.id, events: sent, delivered });
  });

  return router;
}
