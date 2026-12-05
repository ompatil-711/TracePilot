import type { Request, RequestHandler } from "express";
import type { DataSource } from "typeorm";
import { User } from "../db/entities/user.js";
import { unauthorized } from "../http/errors.js";
import { verifyAccessToken } from "./tokens.js";

export interface AuthContext {
  user: User;
}

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
  }
}

export function requireAuth(db: DataSource, jwtKey: Uint8Array): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    const claims = token ? await verifyAccessToken(jwtKey, token) : null;
    if (!claims) throw unauthorized();

    const user = await db.getRepository(User).findOneBy({ id: claims.userId });
    if (!user || (user.expiresAt !== null && user.expiresAt <= new Date())) {
      throw unauthorized();
    }

    req.auth = { user };
    next();
  };
}

export function authOf(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}
