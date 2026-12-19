import { randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { writeAudit } from "../audit/audit.js";
import { authOf } from "../auth/require-auth.js";
import { ProjectMember, type ProjectRole } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { User } from "../db/entities/user.js";
import { conflict } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { issuesRouter, type IssueAiOptions } from "../issues/issue-routes.js";
import { projectStats } from "../issues/stats.js";
import { keysRouter } from "../keys/key-routes.js";
import { projectAccessOf, requireProjectRole } from "./access.js";

export const TESTER_PROJECT_LIMIT = 1;
const RETENTION_DAYS = { owner: 30, tester: 7 } as const;

const name = z.string().trim().min(2).max(100);
const createSchema = z.object({ name });
const updateSchema = z.object({ name }).strict();

export function toProjectView(project: Project, role: ProjectRole) {
  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    kind: project.kind,
    retentionDays: project.retentionDays,
    createdAt: project.createdAt.toISOString(),
    role,
  };
}

function slugFor(projectName: string): string {
  const base = projectName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || "project"}-${randomBytes(3).toString("hex")}`;
}

export function projectsRouter(
  db: DataSource,
  requireAuth: RequestHandler,
  ai: IssueAiOptions = {},
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", async (req, res) => {
    const { user } = authOf(req);
    const memberships = await db.getRepository(ProjectMember).find({
      where: { userId: user.id },
      relations: { project: true },
      order: { createdAt: "ASC" },
    });
    res.json({
      projects: memberships.flatMap((m) => (m.project ? [toProjectView(m.project, m.role)] : [])),
    });
  });

  router.post("/", async (req, res) => {
    const { user } = authOf(req);
    const body = validate(createSchema, req.body);

    const project = await db.transaction(async (manager) => {
      await manager.findOne(User, { where: { id: user.id }, lock: { mode: "pessimistic_write" } });
      if (user.role === "tester") {
        const owned = await manager.countBy(Project, { createdById: user.id });
        if (owned >= TESTER_PROJECT_LIMIT) {
          throw conflict("Tester accounts can have one project");
        }
      }

      const created = manager.create(Project, {
        name: body.name,
        slug: slugFor(body.name),
        kind: user.role === "tester" ? "tester" : "owner",
        retentionDays: RETENTION_DAYS[user.role],
        createdById: user.id,
      });
      await manager.save(created);
      await manager.insert(ProjectMember, {
        projectId: created.id,
        userId: user.id,
        role: "owner",
      });
      await writeAudit(manager, {
        action: "project.created",
        actorId: user.id,
        projectId: created.id,
        targetType: "project",
        targetId: created.id,
      });
      return created;
    });

    res.status(201).json({ project: toProjectView(project, "owner") });
  });

  router.get("/:id", requireProjectRole(db, "viewer"), (req, res) => {
    const { project, role } = projectAccessOf(req);
    res.json({ project: toProjectView(project, role) });
  });

  router.get("/:id/stats", requireProjectRole(db, "viewer"), async (req, res) => {
    const { project } = projectAccessOf(req);
    res.json(await projectStats(db, project.id));
  });

  router.patch("/:id", requireProjectRole(db, "owner"), async (req, res) => {
    const { user } = authOf(req);
    const { project, role } = projectAccessOf(req);
    const body = validate(updateSchema, req.body);

    await db.transaction(async (manager) => {
      await manager.update(Project, { id: project.id }, { name: body.name });
      await writeAudit(manager, {
        action: "project.renamed",
        actorId: user.id,
        projectId: project.id,
        targetType: "project",
        targetId: project.id,
      });
    });
    project.name = body.name;
    res.json({ project: toProjectView(project, role) });
  });

  router.delete("/:id", requireProjectRole(db, "owner"), async (req, res) => {
    const { user } = authOf(req);
    const { project } = projectAccessOf(req);

    await db.transaction(async (manager) => {
      await manager.delete(Project, { id: project.id });
      await writeAudit(manager, {
        action: "project.deleted",
        actorId: user.id,
        targetType: "project",
        targetId: project.id,
      });
    });
    res.status(204).end();
  });

  router.use("/:id/keys", keysRouter(db));
  router.use("/:id/issues", issuesRouter(db, ai));

  return router;
}
