import { Router, type RequestHandler } from "express";
import { IsNull, type DataSource } from "typeorm";
import { z } from "zod";
import { writeAudit } from "../audit/audit.js";
import { authOf } from "../auth/require-auth.js";
import { Invite } from "../db/entities/invite.js";
import { User } from "../db/entities/user.js";
import { SWITCH_NAMES } from "../db/entities/switch.js";
import { conflict, notFound } from "../http/errors.js";
import { validate } from "../http/validate.js";
import type { EventsQueue } from "../queue/events-queue.js";
import { listInvites, listTesters, queueStatus, usageToday } from "./admin-queries.js";
import { createInviteCode } from "./bootstrap.js";
import { requireOwner } from "./require-owner.js";
import { deleteTester } from "./tester-cleanup.js";
import type { Switches } from "./switches.js";

const inviteBody = z
  .object({
    days: z.number().int().min(1).max(30).default(7),
    aiAllowed: z.boolean().default(false),
  })
  .strict();
const inviteParams = z.object({ inviteId: z.uuid() });
const testerParams = z.object({ userId: z.uuid() });
const testerBody = z.object({ aiAllowed: z.boolean() }).strict();
const switchBody = z.object({ name: z.enum(SWITCH_NAMES), enabled: z.boolean() }).strict();

export interface AdminDeps {
  db: DataSource;
  queue: EventsQueue;
  switches: Switches;
  requireAuth: RequestHandler;
}

export function adminRouter({ db, queue, switches, requireAuth }: AdminDeps): Router {
  const router = Router();
  router.use(requireAuth, requireOwner);

  router.get("/invites", async (_req, res) => {
    res.json({ invites: await listInvites(db) });
  });

  router.post("/invites", async (req, res) => {
    const body = validate(inviteBody, req.body);
    const { code, expiresAt } = await createInviteCode(db, body);
    res.status(201).json({ code, expiresAt: expiresAt.toISOString() });
  });

  router.delete("/invites/:inviteId", async (req, res) => {
    const { inviteId } = validate(inviteParams, req.params);
    await db.transaction(async (manager) => {
      const { affected } = await manager.delete(Invite, { id: inviteId, usedAt: IsNull() });
      if (!affected) {
        if (await manager.existsBy(Invite, { id: inviteId })) {
          throw conflict("This invite was already used");
        }
        throw notFound("Invite not found");
      }
      await writeAudit(manager, {
        action: "invite.cancelled",
        actorId: authOf(req).user.id,
        targetType: "invite",
        targetId: inviteId,
      });
    });
    res.status(204).end();
  });

  router.get("/testers", async (_req, res) => {
    res.json({ testers: await listTesters(db) });
  });

  router.patch("/testers/:userId", async (req, res) => {
    const { userId } = validate(testerParams, req.params);
    const { aiAllowed } = validate(testerBody, req.body);
    await db.transaction(async (manager) => {
      const tester = await manager.findOne(User, {
        where: { id: userId, role: "tester" },
        lock: { mode: "pessimistic_write" },
      });
      if (!tester) throw notFound("Tester not found");
      if (tester.aiAllowed === aiAllowed) return;
      await manager.update(
        User,
        { id: userId },
        aiAllowed ? { aiAllowed } : { aiAllowed, aiConsentAt: null },
      );
      await writeAudit(manager, {
        action: aiAllowed ? "tester.ai_allowed" : "tester.ai_removed",
        actorId: authOf(req).user.id,
        targetType: "user",
        targetId: userId,
      });
    });
    const tester = (await listTesters(db)).find((t) => t.id === userId);
    res.json({ tester });
  });

  router.delete("/testers/:userId", async (req, res) => {
    const { userId } = validate(testerParams, req.params);
    const actorId = authOf(req).user.id;
    const deleted = await db.transaction((manager) => deleteTester(manager, userId, actorId));
    if (!deleted) throw notFound("Tester not found");
    res.status(204).end();
  });

  router.get("/usage", async (_req, res) => {
    res.json(await usageToday(db));
  });

  router.get("/queue", async (_req, res) => {
    res.json(await queueStatus(queue));
  });

  router.get("/switches", async (_req, res) => {
    res.json({ switches: await switches.list() });
  });

  router.patch("/switches", async (req, res) => {
    const { name, enabled } = validate(switchBody, req.body);
    res.json({ switch: await switches.set(name, enabled, authOf(req).user.id) });
  });

  return router;
}
