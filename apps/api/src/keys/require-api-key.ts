import type { Request, RequestHandler } from "express";
import { IsNull, type DataSource } from "typeorm";
import { sha256Hex } from "../auth/crypto.js";
import { ApiKey } from "../db/entities/api-key.js";
import type { ProjectKind } from "../db/entities/project.js";
import type { User } from "../db/entities/user.js";
import { AppError } from "../http/errors.js";
import { looksLikeApiKey } from "./api-key-format.js";

export const API_KEY_HEADER = "x-api-key";
const LAST_USED_EVERY_MS = 60_000;

export interface KeyContext {
  keyId: string;
  projectId: string;
  projectKind: ProjectKind;
}

declare module "express-serve-static-core" {
  interface Request {
    apiKey?: KeyContext;
  }
}

const invalidKey = () =>
  new AppError(401, "INVALID_API_KEY", "The API key is missing or not valid");

function isExpiredOwner(user: User | null | undefined): boolean {
  return !user || (user.expiresAt !== null && user.expiresAt <= new Date());
}

export function requireApiKey(db: DataSource): RequestHandler {
  return async (req, _res, next) => {
    const raw = req.headers[API_KEY_HEADER];
    if (!looksLikeApiKey(raw)) throw invalidKey();

    const key = await db.getRepository(ApiKey).findOne({
      where: { keyHash: sha256Hex(raw), revokedAt: IsNull() },
      relations: { project: { createdBy: true } },
    });
    if (!key?.project) throw invalidKey();
    if (key.project.kind === "tester" && isExpiredOwner(key.project.createdBy)) {
      throw new AppError(403, "ACCOUNT_EXPIRED", "This tester account has expired");
    }

    const now = Date.now();
    if (!key.lastUsedAt || now - key.lastUsedAt.getTime() > LAST_USED_EVERY_MS) {
      await db.getRepository(ApiKey).update({ id: key.id }, { lastUsedAt: new Date(now) });
    }

    req.apiKey = { keyId: key.id, projectId: key.projectId, projectKind: key.project.kind };
    next();
  };
}

export function apiKeyOf(req: Request): KeyContext {
  if (!req.apiKey) throw invalidKey();
  return req.apiKey;
}
