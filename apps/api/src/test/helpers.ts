import { pino } from "pino";
import request from "supertest";
import { DataSource, type DataSource as DataSourceType } from "typeorm";
import { createApp } from "../app.js";
import { hashPassword, sha256Hex } from "../auth/crypto.js";
import { Invite } from "../db/entities/invite.js";
import type { AuthLimitConfig } from "../http/rate-limits.js";
import { User, type UserRole } from "../db/entities/user.js";

export const silentLogger = pino({ level: "silent" });
export const TEST_AUTH_SECRET = "t".repeat(48);

const unusedDatabase = new DataSource({ type: "postgres" });

const RELAXED_LIMITS: AuthLimitConfig = {
  signupPerHour: 1000,
  loginFailuresPerIp: 1000,
  loginFailuresPerEmail: 1000,
  refreshPerIp: 1000,
};

export function testApp(
  db: DataSourceType = unusedDatabase,
  corsOrigins: string[] = ["http://localhost:5173"],
  authLimits: AuthLimitConfig = RELAXED_LIMITS,
) {
  return createApp({
    authLimits,
    env: {
      NODE_ENV: "test",
      CORS_ORIGINS: corsOrigins,
      TRUST_PROXY_HOPS: 0,
      AUTH_SECRET: TEST_AUTH_SECRET,
    },
    logger: silentLogger,
    db,
  });
}

export interface ErrorBody {
  code: string;
  message: string;
  requestId?: string;
  details?: { path: string; message: string }[];
}

export function errorOf(res: { body: unknown }): ErrorBody {
  return (res.body as { error: ErrorBody }).error;
}

export async function createUser(
  db: DataSourceType,
  options: { email: string; password: string; role?: UserRole; expiresAt?: Date | null },
): Promise<User> {
  const user = db.getRepository(User).create({
    email: options.email,
    passwordHash: await hashPassword(options.password),
    role: options.role ?? "owner",
    aiAllowed: false,
    aiConsentAt: null,
    lastLoginAt: null,
    expiresAt: options.expiresAt ?? null,
  });
  return db.getRepository(User).save(user);
}

export async function createInvite(
  db: DataSourceType,
  options: { code: string; createdById: string; expiresAt?: Date; aiAllowed?: boolean },
): Promise<Invite> {
  const invite = db.getRepository(Invite).create({
    codeHash: sha256Hex(options.code),
    createdById: options.createdById,
    aiAllowed: options.aiAllowed ?? false,
    expiresAt: options.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000),
    usedAt: null,
    usedById: null,
  });
  return db.getRepository(Invite).save(invite);
}

export function cookieFrom(res: { headers: Record<string, unknown> }, name: string) {
  const raw = res.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw.filter((c): c is string => typeof c === "string") : [];
  const match = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  return match ? { header: match, pair: match.split(";")[0] ?? "" } : undefined;
}

export async function loginToken(
  app: ReturnType<typeof testApp>,
  email: string,
  password: string,
): Promise<string> {
  const res = await request(app).post("/v1/auth/login").send({ email, password });
  const body = res.body as { accessToken?: string };
  if (res.status !== 200 || !body.accessToken) throw new Error(`login failed for ${email}`);
  return body.accessToken;
}
