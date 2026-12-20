import { Router, type RequestHandler } from "express";
import type { DataSource } from "typeorm";
import type { LlmProvider } from "@tracepilot/ai";
import { explainIssue, getExplainState } from "../ai/explain-issue.js";
import { findSimilarIssues } from "../ai/similar-issues.js";
import { writeAudit } from "../audit/audit.js";
import { authOf } from "../auth/require-auth.js";
import type { ProjectRole } from "../db/entities/project-member.js";
import { forbidden } from "../http/errors.js";
import { createLimiter } from "../http/rate-limits.js";
import { validate } from "../http/validate.js";
import type { EmbedScheduler } from "../queue/ai-queue.js";
import { hasRole, projectAccessOf, requireProjectRole } from "../projects/access.js";
import { addNote, changeStatus, noteSchema, statusChangeSchema } from "./issue-actions.js";
import {
  getIssueDetail,
  issueListQuery,
  issueParams,
  listIssues,
  toNoteView,
} from "./issue-queries.js";

function atLeast(minimum: ProjectRole): RequestHandler {
  return (req, _res, next) => {
    if (!hasRole(projectAccessOf(req).role, minimum)) throw forbidden();
    next();
  };
}

export interface IssueAiOptions {
  scheduleEmbed?: EmbedScheduler | undefined;
  llm?: LlmProvider | undefined;
  testerAiOn?: () => Promise<boolean>;
  explainPerWindow?: number;
}

export const EXPLAIN_WINDOW_MS = 15 * 60 * 1000;
export const EXPLAIN_PER_WINDOW = 10;

export function issuesRouter(db: DataSource, ai: IssueAiOptions = {}): Router {
  const { scheduleEmbed } = ai;
  const explainDeps = {
    db,
    llm: ai.llm,
    testerAiOn: ai.testerAiOn ?? (() => Promise.resolve(false)),
  };
  const explainLimit = createLimiter(EXPLAIN_WINDOW_MS, ai.explainPerWindow ?? EXPLAIN_PER_WINDOW, {
    keyGenerator: (req) => `user:${authOf(req).user.id}`,
  });
  const router = Router({ mergeParams: true });
  router.use(requireProjectRole(db, "viewer"));
  const statusBody = statusChangeSchema();
  const noteBody = noteSchema();

  router.get("/", async (req, res) => {
    const { project } = projectAccessOf(req);
    const query = validate(issueListQuery, req.query);
    res.json(await listIssues(db, project.id, query));
  });

  router.get("/:issueId", async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    res.json(await getIssueDetail(db, project.id, issueId, { viewerId: authOf(req).user.id }));
  });

  router.get("/:issueId/similar", async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    res.json(await findSimilarIssues(db, project.id, issueId));
  });

  router.get("/:issueId/explain", async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    res.json(await getExplainState(explainDeps, project.id, issueId));
  });

  router.post("/:issueId/explain", atLeast("member"), explainLimit, async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    const result = await explainIssue(explainDeps, project.id, issueId);
    if (!result.cached) {
      await writeAudit(db.manager, {
        action: "ai.explanation_generated",
        actorId: authOf(req).user.id,
        projectId: project.id,
        targetType: "issue",
        targetId: issueId,
      });
    }
    req.log.info(
      { issueId, cached: result.cached, droppedCitations: result.droppedCitations },
      "AI explanation served",
    );
    res.json(result);
  });

  router.patch("/:issueId", atLeast("member"), async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    const change = validate(statusBody, req.body);
    const actor = { kind: "member" as const, userId: authOf(req).user.id };
    const result = await changeStatus(db, project.id, issueId, actor, change);
    if (scheduleEmbed && change.status === "resolved" && change.note) {
      await scheduleEmbed(issueId).catch((error: unknown) => {
        req.log.warn(
          { reason: error instanceof Error ? error.message : "unknown" },
          "Could not schedule embedding",
        );
      });
    }
    res.json({ issue: result.issue });
  });

  router.post("/:issueId/notes", atLeast("member"), async (req, res) => {
    const { project } = projectAccessOf(req);
    const { issueId } = validate(issueParams, req.params);
    const { body } = validate(noteBody, req.body);
    const userId = authOf(req).user.id;
    const note = await addNote(db, project.id, issueId, { kind: "member", userId }, body);
    res.status(201).json({ note: toNoteView(note, userId) });
  });

  return router;
}
