import type { Request, RequestHandler } from "express";
import { MoreThan, type DataSource } from "typeorm";
import { sha256Hex } from "../auth/crypto.js";
import { DemoSession } from "../db/entities/demo-session.js";
import { AppError } from "../http/errors.js";

export const DEMO_COOKIE = "tp_demo";

export interface DemoContext {
  sessionId: string;
  projectId: string;
  expiresAt: Date;
}

declare module "express-serve-static-core" {
  interface Request {
    demo?: DemoContext;
  }
}

export const noDemoSession = () =>
  new AppError(
    401,
    "DEMO_SESSION_REQUIRED",
    "Start the demo first; your demo session may have ended",
  );

export function demoTokenOf(req: Request): string | undefined {
  const value: unknown = req.cookies?.[DEMO_COOKIE];
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : undefined;
}

export function requireDemoSession(
  db: DataSource,
  projectId: () => string | undefined,
): RequestHandler {
  return async (req, _res, next) => {
    const token = demoTokenOf(req);
    const demoProjectId = projectId();
    if (!token || !demoProjectId) throw noDemoSession();
    const session = await db.getRepository(DemoSession).findOneBy({
      tokenHash: sha256Hex(token),
      expiresAt: MoreThan(new Date()),
    });
    if (!session) throw noDemoSession();
    req.demo = { sessionId: session.id, projectId: demoProjectId, expiresAt: session.expiresAt };
    next();
  };
}

export function demoOf(req: Request): DemoContext {
  if (!req.demo) throw noDemoSession();
  return req.demo;
}
