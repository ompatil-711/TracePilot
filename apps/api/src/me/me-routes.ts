import { Router, type RequestHandler } from "express";
import type { DataSource } from "typeorm";
import { toPublicUser } from "../auth/auth-service.js";
import { authOf } from "../auth/require-auth.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { toProjectView } from "../projects/project-routes.js";

export function meRouter(db: DataSource, requireAuth: RequestHandler): Router {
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
      user: toPublicUser(user),
      projects: memberships.flatMap((m) => (m.project ? [toProjectView(m.project, m.role)] : [])),
    });
  });

  return router;
}
