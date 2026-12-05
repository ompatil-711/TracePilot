import type { Request, RequestHandler } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { authOf } from "../auth/require-auth.js";
import { ProjectMember, type ProjectRole } from "../db/entities/project-member.js";
import type { Project } from "../db/entities/project.js";
import { AppError, forbidden, notFound } from "../http/errors.js";

const ROLE_RANK: Record<ProjectRole, number> = { viewer: 1, member: 2, owner: 3 };

export interface ProjectAccess {
  project: Project;
  role: ProjectRole;
}

declare module "express-serve-static-core" {
  interface Request {
    projectAccess?: ProjectAccess;
  }
}

const projectId = z.uuid();

export function hasRole(role: ProjectRole, minimum: ProjectRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export function requireProjectRole(db: DataSource, minimum: ProjectRole): RequestHandler {
  return async (req, _res, next) => {
    const { user } = authOf(req);
    const parsed = projectId.safeParse(req.params.id);
    if (!parsed.success) throw notFound("Project not found");

    const membership = await db.getRepository(ProjectMember).findOne({
      where: { projectId: parsed.data, userId: user.id },
      relations: { project: true },
    });
    if (!membership?.project) throw notFound("Project not found");
    if (!hasRole(membership.role, minimum)) throw forbidden();

    req.projectAccess = { project: membership.project, role: membership.role };
    next();
  };
}

export function projectAccessOf(req: Request): ProjectAccess {
  if (!req.projectAccess) throw new AppError(500, "INTERNAL", "Project access was not checked");
  return req.projectAccess;
}
