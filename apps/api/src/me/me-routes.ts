import { Router } from "express";
import type { DataSource } from "typeorm";
import { toPublicUser } from "../auth/auth-service.js";
import { authOf, requireAuth } from "../auth/require-auth.js";
import { ProjectMember } from "../db/entities/project-member.js";

export function meRouter(db: DataSource, jwtKey: Uint8Array): Router {
  const router = Router();

  router.get("/me", requireAuth(db, jwtKey), async (req, res) => {
    const { user } = authOf(req);
    const memberships = await db.getRepository(ProjectMember).find({
      where: { userId: user.id },
      relations: { project: true },
      order: { createdAt: "ASC" },
    });
    res.json({
      user: toPublicUser(user),
      projects: memberships.map((membership) => ({
        id: membership.projectId,
        name: membership.project?.name,
        slug: membership.project?.slug,
        kind: membership.project?.kind,
        role: membership.role,
      })),
    });
  });

  return router;
}
