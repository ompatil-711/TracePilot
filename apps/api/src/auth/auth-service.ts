import { randomUUID } from "node:crypto";
import { IsNull, MoreThan, type DataSource, type EntityManager } from "typeorm";
import { writeAudit } from "../audit/audit.js";
import { Invite } from "../db/entities/invite.js";
import { RefreshToken } from "../db/entities/refresh-token.js";
import { User } from "../db/entities/user.js";
import { AppError, conflict, unauthorized } from "../http/errors.js";
import { countActiveTesters, MAX_ACTIVE_TESTERS } from "../admin/tester-cleanup.js";
import {
  hashIp,
  hashPassword,
  randomToken,
  sha256Hex,
  spendPasswordCheck,
  verifyPassword,
  type AuthKeys,
} from "./crypto.js";
import { ACCESS_TOKEN_SECONDS, signAccessToken } from "./tokens.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_DAYS = 14;
export const SESSION_IDLE_MINUTES = 60;

export function refreshExpiry(familyStartedAt: Date, now: Date): Date {
  const idle = now.getTime() + SESSION_IDLE_MINUTES * 60 * 1000;
  const absolute = familyStartedAt.getTime() + REFRESH_TOKEN_DAYS * DAY_MS;
  return new Date(Math.min(idle, absolute));
}
export const TESTER_ACCOUNT_DAYS = 7;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

export interface PublicUser {
  id: string;
  email: string;
  role: User["role"];
  aiAllowed: boolean;
  expiresAt: string | null;
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: PublicUser;
}

export interface SignupInput {
  inviteCode: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

type RefreshOutcome = { ok: true; session: Session } | { ok: false };

const invalidCredentials = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
const invalidInvite = () =>
  new AppError(400, "INVALID_INVITE", "This invite code is not valid or has expired");
const sessionExpired = () => unauthorized("Your session has ended, please log in again");

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    aiAllowed: user.aiAllowed,
    expiresAt: user.expiresAt ? user.expiresAt.toISOString() : null,
  };
}

function isExpired(user: User, now = new Date()): boolean {
  return user.expiresAt !== null && user.expiresAt <= now;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export class AuthService {
  constructor(
    private readonly db: DataSource,
    private readonly keys: AuthKeys,
  ) {}

  async signup(input: SignupInput, meta: RequestMeta): Promise<Session> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);

    try {
      return await this.db.transaction(async (manager) => {
        const invite = await manager.findOne(Invite, {
          where: {
            codeHash: sha256Hex(input.inviteCode),
            usedAt: IsNull(),
            expiresAt: MoreThan(new Date()),
          },
          lock: { mode: "pessimistic_write" },
        });
        if (!invite) throw invalidInvite();

        if (await manager.existsBy(User, { email })) {
          throw conflict("An account with this email already exists");
        }

        await manager.query("SELECT pg_advisory_xact_lock(hashtext('tracepilot:tester-signup'))");
        if ((await countActiveTesters(manager)) >= MAX_ACTIVE_TESTERS) {
          throw new AppError(403, "TESTER_LIMIT", "All tester places are taken right now");
        }

        const user = manager.create(User, {
          email,
          passwordHash,
          role: "tester",
          aiAllowed: invite.aiAllowed,
          aiConsentAt: null,
          lastLoginAt: new Date(),
          expiresAt: new Date(Date.now() + TESTER_ACCOUNT_DAYS * DAY_MS),
        });
        await manager.save(user);

        await manager.update(Invite, { id: invite.id }, { usedAt: new Date(), usedById: user.id });
        await writeAudit(manager, {
          action: "auth.signup",
          actorId: user.id,
          targetType: "invite",
          targetId: invite.id,
          ipHash: hashIp(this.keys.ipKey, meta.ip),
        });

        return (await this.issueSession(manager, user, randomUUID(), meta)).session;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("An account with this email already exists");
      if (error instanceof AppError && error.code === "INVALID_INVITE") {
        await writeAudit(this.db.manager, {
          action: "auth.signup_refused",
          ipHash: hashIp(this.keys.ipKey, meta.ip),
        });
      }
      throw error;
    }
  }

  async login(input: LoginInput, meta: RequestMeta): Promise<Session> {
    const email = input.email.trim().toLowerCase();
    const ipHash = hashIp(this.keys.ipKey, meta.ip);
    const user = await this.db.getRepository(User).findOneBy({ email });

    if (!user) {
      await spendPasswordCheck(input.password);
      await writeAudit(this.db.manager, { action: "auth.login_failed", ipHash });
      throw invalidCredentials();
    }

    if (!(await verifyPassword(user.passwordHash, input.password))) {
      await writeAudit(this.db.manager, {
        action: "auth.login_failed",
        actorId: user.id,
        ipHash,
      });
      throw invalidCredentials();
    }

    if (isExpired(user)) {
      await writeAudit(this.db.manager, { action: "auth.login_expired", actorId: user.id, ipHash });
      throw new AppError(403, "ACCOUNT_EXPIRED", "This tester account has expired");
    }

    return this.db.transaction(async (manager) => {
      user.lastLoginAt = new Date();
      await manager.update(User, { id: user.id }, { lastLoginAt: user.lastLoginAt });
      await writeAudit(manager, { action: "auth.login", actorId: user.id, ipHash });
      return (await this.issueSession(manager, user, randomUUID(), meta)).session;
    });
  }

  async refresh(rawToken: string, meta: RequestMeta): Promise<Session> {
    const outcome = await this.db.transaction(async (manager): Promise<RefreshOutcome> => {
      const now = new Date();
      const current = await manager.findOne(RefreshToken, {
        where: { tokenHash: sha256Hex(rawToken) },
        lock: { mode: "pessimistic_write" },
      });
      if (!current) return { ok: false };

      if (current.revokedAt) {
        if (!current.replacedById) return { ok: false };
        await this.revokeFamily(manager, current.familyId, now);
        await writeAudit(manager, {
          action: "auth.refresh_reuse_detected",
          actorId: current.userId,
          ipHash: hashIp(this.keys.ipKey, meta.ip),
        });
        return { ok: false };
      }

      if (current.expiresAt <= now) return { ok: false };

      const user = await manager.findOneBy(User, { id: current.userId });
      if (!user || isExpired(user, now)) {
        await this.revokeFamily(manager, current.familyId, now);
        return { ok: false };
      }

      const started: { started: Date | null }[] = await manager.query(
        `SELECT min(created_at) AS started FROM refresh_tokens WHERE family_id = $1`,
        [current.familyId],
      );
      const familyStartedAt = started[0]?.started ?? current.createdAt;
      if (refreshExpiry(familyStartedAt, now) <= now) {
        await this.revokeFamily(manager, current.familyId, now);
        return { ok: false };
      }
      const next = await this.issueSession(manager, user, current.familyId, meta, familyStartedAt);
      await manager.update(
        RefreshToken,
        { id: current.id },
        { revokedAt: now, replacedById: next.tokenId },
      );
      return { ok: true, session: next.session };
    });

    if (!outcome.ok) throw sessionExpired();
    return outcome.session;
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.db.transaction(async (manager) => {
      const token = await manager.findOneBy(RefreshToken, { tokenHash: sha256Hex(rawToken) });
      if (!token) return;
      await this.revokeFamily(manager, token.familyId, new Date());
      await writeAudit(manager, { action: "auth.logout", actorId: token.userId });
    });
  }

  private async revokeFamily(manager: EntityManager, familyId: string, now: Date): Promise<void> {
    await manager.update(RefreshToken, { familyId, revokedAt: IsNull() }, { revokedAt: now });
  }

  private async issueSession(
    manager: EntityManager,
    user: User,
    familyId: string,
    meta: RequestMeta,
    familyStartedAt = new Date(),
  ): Promise<{ session: Session; tokenId: string }> {
    const refreshToken = randomToken();
    const refreshExpiresAt = refreshExpiry(familyStartedAt, new Date());
    const stored = manager.create(RefreshToken, {
      userId: user.id,
      familyId,
      tokenHash: sha256Hex(refreshToken),
      expiresAt: refreshExpiresAt,
      revokedAt: null,
      replacedById: null,
      userAgent: meta.userAgent?.slice(0, 256) ?? null,
    });
    await manager.save(stored);

    const accessToken = await signAccessToken(this.keys.jwtKey, {
      userId: user.id,
      role: user.role,
    });
    return {
      tokenId: stored.id,
      session: {
        accessToken,
        expiresIn: ACCESS_TOKEN_SECONDS,
        refreshToken,
        refreshExpiresAt,
        user: toPublicUser(user),
      },
    };
  }
}
