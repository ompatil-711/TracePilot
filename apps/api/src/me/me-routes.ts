import { Router, type RequestHandler } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { aiStatus } from "../ai/ai-access.js";
import { writeAudit } from "../audit/audit.js";
import { toPublicUser } from "../auth/auth-service.js";
import { authOf } from "../auth/require-auth.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { User } from "../db/entities/user.js";
import { AppError } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { toProjectView } from "../projects/project-routes.js";

const consentBody = z
  .object({
    adult: z.literal(true),
    outsideRestrictedRegions: z.literal(true),
    testDataOnly: z.literal(true),
    googleMayUseData: z.literal(true),
  })
  .strict();

type AiSubject = Pick<User, "role" | "aiAllowed" | "aiConsentAt">;

export function meRouter(
  db: DataSource,
  requireAuth: RequestHandler,
  testerAiOn: () => Promise<boolean>,
): Router {
  const router = Router();
  router.use(requireAuth);

  const aiView = async (user: AiSubject) => ({
    status: aiStatus(user, await testerAiOn()),
    allowed: user.role === "owner" || user.aiAllowed,
    consentAt: user.aiConsentAt?.toISOString() ?? null,
  });

  router.get("/", async (req, res) => {
    const { user } = authOf(req);
    const memberships = await db.getRepository(ProjectMember).find({
      where: { userId: user.id },
      relations: { project: true },
      order: { createdAt: "ASC" },
    });
    res.json({
      user: toPublicUser(user),
      ai: await aiView(user),
      projects: memberships.flatMap((m) => (m.project ? [toProjectView(m.project, m.role)] : [])),
    });
  });

  router.get("/ai", async (req, res) => {
    res.json({ ai: await aiView(authOf(req).user) });
  });

  router.post("/ai-consent", async (req, res) => {
    const { user } = authOf(req);
    validate(consentBody, req.body);
    if (user.role !== "tester") {
      throw new AppError(409, "CONSENT_NOT_NEEDED", "This account does not need AI consent");
    }
    const consentAt = await db.transaction(async (manager) => {
      const fresh = await manager.findOne(User, {
        where: { id: user.id },
        lock: { mode: "pessimistic_write" },
      });
      if (!fresh?.aiAllowed) {
        throw new AppError(403, "AI_NOT_ALLOWED", "Live AI is not available for this account");
      }
      if (fresh.aiConsentAt) return fresh.aiConsentAt;
      const now = new Date();
      await manager.update(User, { id: user.id }, { aiConsentAt: now });
      await writeAudit(manager, {
        action: "ai.consent_given",
        actorId: user.id,
        targetType: "user",
        targetId: user.id,
      });
      return now;
    });
    res.json({ ai: await aiView({ ...user, aiAllowed: true, aiConsentAt: consentAt }) });
  });

  router.delete("/ai-consent", async (req, res) => {
    const { user } = authOf(req);
    if (user.aiConsentAt) {
      await db.transaction(async (manager) => {
        await manager.update(User, { id: user.id }, { aiConsentAt: null });
        await writeAudit(manager, {
          action: "ai.consent_withdrawn",
          actorId: user.id,
          targetType: "user",
          targetId: user.id,
        });
      });
    }
    res.json({ ai: await aiView({ ...user, aiConsentAt: null }) });
  });

  return router;
}
