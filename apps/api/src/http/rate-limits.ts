import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit, type Options } from "express-rate-limit";
import { AppError } from "./errors.js";

export interface AuthLimitConfig {
  signupPerHour: number;
  loginFailuresPerIp: number;
  loginFailuresPerEmail: number;
  refreshPerIp: number;
}

export const DEFAULT_AUTH_LIMITS: AuthLimitConfig = {
  signupPerHour: 5,
  loginFailuresPerIp: 20,
  loginFailuresPerEmail: 5,
  refreshPerIp: 60,
};

export interface AuthLimits {
  signup: RequestHandler;
  login: RequestHandler[];
  refresh: RequestHandler;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function ipOf(req: Request): string {
  return ipKeyGenerator(req.ip ?? "unknown");
}

function emailOf(req: Request): string {
  const body: unknown = req.body;
  if (typeof body === "object" && body !== null && "email" in body) {
    const { email } = body;
    if (typeof email === "string" && email.length <= 254) {
      return `email:${email.trim().toLowerCase()}`;
    }
  }
  return `ip:${ipOf(req)}`;
}

export function createLimiter(
  windowMs: number,
  limit: number,
  extra: Partial<Options> = {},
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: ipOf,
    handler: (_req, _res, next) => {
      next(new AppError(429, "RATE_LIMITED", "Too many attempts, please try again later"));
    },
    ...extra,
  });
}

export function createAuthLimits(config: AuthLimitConfig = DEFAULT_AUTH_LIMITS): AuthLimits {
  return {
    signup: createLimiter(ONE_HOUR, config.signupPerHour),
    login: [
      createLimiter(FIFTEEN_MINUTES, config.loginFailuresPerIp, { skipSuccessfulRequests: true }),
      createLimiter(FIFTEEN_MINUTES, config.loginFailuresPerEmail, {
        skipSuccessfulRequests: true,
        keyGenerator: emailOf,
      }),
    ],
    refresh: createLimiter(FIFTEEN_MINUTES, config.refreshPerIp),
  };
}
