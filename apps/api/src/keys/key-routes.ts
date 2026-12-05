import { Router } from "express";
import { IsNull, type DataSource } from "typeorm";
import { z } from "zod";
import { writeAudit } from "../audit/audit.js";
import { authOf } from "../auth/require-auth.js";
import { ApiKey } from "../db/entities/api-key.js";
import { Project } from "../db/entities/project.js";
import { conflict, notFound } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { projectAccessOf, requireProjectRole } from "../projects/access.js";
import { generateApiKey } from "./api-key-format.js";

export const ACTIVE_KEY_LIMIT = { owner: 10, demo: 1, tester: 1 } as const;

const createSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();
const keyId = z.uuid();

export function toKeyView(key: ApiKey) {
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
    createdAt: key.createdAt.toISOString(),
  };
}

export function keysRouter(db: DataSource): Router {
  const router = Router({ mergeParams: true });
  router.use(requireProjectRole(db, "owner"));

  router.get("/", async (req, res) => {
    const { project } = projectAccessOf(req);
    const keys = await db.getRepository(ApiKey).find({
      where: { projectId: project.id },
      order: { createdAt: "DESC" },
    });
    res.json({ keys: keys.map(toKeyView) });
  });

  router.post("/", async (req, res) => {
    const { user } = authOf(req);
    const { project } = projectAccessOf(req);
    const body = validate(createSchema, req.body);
    const generated = generateApiKey();

    const saved = await db.transaction(async (manager) => {
      await manager.findOne(Project, {
        where: { id: project.id },
        lock: { mode: "pessimistic_write" },
      });
      const active = await manager.countBy(ApiKey, { projectId: project.id, revokedAt: IsNull() });
      if (active >= ACTIVE_KEY_LIMIT[project.kind]) {
        throw conflict("This project already has the most active keys allowed; revoke one first");
      }

      const key = manager.create(ApiKey, {
        projectId: project.id,
        name: body.name,
        prefix: generated.prefix,
        keyHash: generated.hash,
        lastUsedAt: null,
        revokedAt: null,
      });
      await manager.save(key);
      await writeAudit(manager, {
        action: "api_key.created",
        actorId: user.id,
        projectId: project.id,
        targetType: "api_key",
        targetId: key.id,
      });
      return key;
    });

    res.status(201).json({ key: generated.key, apiKey: toKeyView(saved) });
  });

  router.delete("/:keyId", async (req, res) => {
    const { user } = authOf(req);
    const { project } = projectAccessOf(req);
    const parsed = keyId.safeParse(req.params.keyId);
    if (!parsed.success) throw notFound("API key not found");

    await db.transaction(async (manager) => {
      const key = await manager.findOneBy(ApiKey, { id: parsed.data, projectId: project.id });
      if (!key) throw notFound("API key not found");
      if (key.revokedAt) return;
      await manager.update(ApiKey, { id: key.id }, { revokedAt: new Date() });
      await writeAudit(manager, {
        action: "api_key.revoked",
        actorId: user.id,
        projectId: project.id,
        targetType: "api_key",
        targetId: key.id,
      });
    });
    res.status(204).end();
  });

  return router;
}
