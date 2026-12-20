import request from "supertest";
import { IsNull, type DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { Invite } from "../db/entities/invite.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { RefreshToken } from "../db/entities/refresh-token.js";
import { User } from "../db/entities/user.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { cookieFrom, createInvite, createUser, errorOf, testApp } from "../test/helpers.js";
import { REFRESH_COOKIE } from "./auth-routes.js";
import { refreshExpiry } from "./auth-service.js";

interface SessionBody {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: { id: string; email: string; role: string; expiresAt: string | null };
}

const sessionOf = (res: { body: unknown }) => res.body as SessionBody;
const PASSWORD = "correct-horse-battery";

let db: DataSource;
let app: ReturnType<typeof testApp>;
let owner: User;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  owner = await createUser(db, { email: "owner@tracepilot.dev", password: PASSWORD });
});

async function signup(email = "tester@example.com", code = "invite-code-1") {
  await createInvite(db, { code, createdById: owner.id });
  return request(app).post("/v1/auth/signup").send({ inviteCode: code, email, password: PASSWORD });
}

describe("signup", () => {
  it("creates a tester with a valid invite and starts a session", async () => {
    const res = await signup("Tester@Example.com");
    expect(res.status).toBe(201);
    const body = sessionOf(res);
    expect(body.tokenType).toBe("Bearer");
    expect(body.user.email).toBe("tester@example.com");
    expect(body.user.role).toBe("tester");
    expect(body.user.expiresAt).not.toBeNull();

    const cookie = cookieFrom(res, REFRESH_COOKIE);
    expect(cookie?.header).toMatch(/HttpOnly/);
    expect(cookie?.header).toMatch(/SameSite=Strict/);
    expect(cookie?.header).toMatch(/Path=\/v1\/auth/);

    const stored = await db.getRepository(User).findOneByOrFail({ email: "tester@example.com" });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    const invite = await db.getRepository(Invite).findOneByOrFail({ createdById: owner.id });
    expect(invite.usedById).toBe(stored.id);
  });

  it("refuses an invite that was already used", async () => {
    await signup("first@example.com", "same-code-123");
    const res = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "same-code-123", email: "second@example.com", password: PASSWORD });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("INVALID_INVITE");
  });

  it("refuses an expired invite", async () => {
    await createInvite(db, {
      code: "old-code-123",
      createdById: owner.id,
      expiresAt: new Date(Date.now() - 1000),
    });
    const res = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "old-code-123", email: "late@example.com", password: PASSWORD });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("INVALID_INVITE");
  });

  it("refuses an email that already has an account, and keeps the invite unused", async () => {
    await createInvite(db, { code: "dupe-code-123", createdById: owner.id });
    const res = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "dupe-code-123", email: "owner@tracepilot.dev", password: PASSWORD });
    expect(res.status).toBe(409);
    const invite = await db.getRepository(Invite).findOneByOrFail({ createdById: owner.id });
    expect(invite.usedAt).toBeNull();
  });

  it("refuses a new tester once 10 are active, and expired testers do not count", async () => {
    for (let i = 0; i < 10; i += 1) {
      await createUser(db, {
        email: `active${i}@example.com`,
        password: PASSWORD,
        role: "tester",
        expiresAt: new Date(Date.now() + 86_400_000),
      });
    }
    const full = await signup("eleventh@example.com", "full-code-123");
    expect(full.status).toBe(403);
    expect(errorOf(full).code).toBe("TESTER_LIMIT");
    const invite = await db.getRepository(Invite).findOneByOrFail({ createdById: owner.id });
    expect(invite.usedAt).toBeNull();

    await db
      .getRepository(User)
      .update({ email: "active0@example.com" }, { expiresAt: new Date(Date.now() - 1000) });
    const res = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "full-code-123", email: "eleventh@example.com", password: PASSWORD });
    expect(res.status).toBe(201);
  });

  it("refuses a short password", async () => {
    await createInvite(db, { code: "short-pw-123", createdById: owner.id });
    const res = await request(app)
      .post("/v1/auth/signup")
      .send({ inviteCode: "short-pw-123", email: "a@example.com", password: "short" });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
  });
});

describe("login", () => {
  it("logs in with the right password", async () => {
    const res = await request(app)
      .post("/v1/auth/login")
      .send({ email: "OWNER@tracepilot.dev", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(sessionOf(res).user.role).toBe("owner");
    expect(cookieFrom(res, REFRESH_COOKIE)).toBeDefined();
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@tracepilot.dev", password: "wrong-password" });
    const unknown = await request(app)
      .post("/v1/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-password" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(errorOf(wrong).message).toBe(errorOf(unknown).message);
    expect(cookieFrom(wrong, REFRESH_COOKIE)).toBeUndefined();

    const failures = await db.getRepository(AuditLog).countBy({ action: "auth.login_failed" });
    expect(failures).toBe(2);
  });

  it("refuses an expired tester", async () => {
    await createUser(db, {
      email: "old@example.com",
      password: PASSWORD,
      role: "tester",
      expiresAt: new Date(Date.now() - 1000),
    });
    const res = await request(app)
      .post("/v1/auth/login")
      .send({ email: "old@example.com", password: PASSWORD });
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe("ACCOUNT_EXPIRED");
  });
});

describe("/v1/me", () => {
  it("needs a token", async () => {
    const res = await request(app).get("/v1/me");
    expect(res.status).toBe(401);
  });

  it("refuses a tampered token", async () => {
    const login = await request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@tracepilot.dev", password: PASSWORD });
    const token = sessionOf(login).accessToken;
    const tampered = `${token.slice(0, -2)}${token.endsWith("aa") ? "bb" : "aa"}`;
    const res = await request(app).get("/v1/me").set("Authorization", `Bearer ${tampered}`);
    expect(res.status).toBe(401);
  });

  it("returns the user and only their projects", async () => {
    const mine = await db
      .getRepository(Project)
      .save({ name: "ZenChat", slug: "zenchat", kind: "owner", createdById: owner.id });
    const other = await createUser(db, { email: "rahul@example.com", password: PASSWORD });
    const theirs = await db
      .getRepository(Project)
      .save({ name: "AgroAid", slug: "agroaid", kind: "owner", createdById: other.id });
    await db.getRepository(ProjectMember).save([
      { projectId: mine.id, userId: owner.id, role: "owner" },
      { projectId: theirs.id, userId: other.id, role: "owner" },
    ]);

    const login = await request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@tracepilot.dev", password: PASSWORD });
    const res = await request(app)
      .get("/v1/me")
      .set("Authorization", `Bearer ${sessionOf(login).accessToken}`);
    expect(res.status).toBe(200);
    const body = res.body as { user: { email: string }; projects: { slug: string }[] };
    expect(body.user.email).toBe("owner@tracepilot.dev");
    expect(body.projects.map((project) => project.slug)).toEqual(["zenchat"]);
  });

  it("refuses a valid token once the user is deleted", async () => {
    const login = await request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@tracepilot.dev", password: PASSWORD });
    await db.getRepository(User).delete({ id: owner.id });
    const res = await request(app)
      .get("/v1/me")
      .set("Authorization", `Bearer ${sessionOf(login).accessToken}`);
    expect(res.status).toBe(401);
  });
});

describe("refresh and logout", () => {
  async function loginCookie() {
    const res = await request(app)
      .post("/v1/auth/login")
      .send({ email: "owner@tracepilot.dev", password: PASSWORD });
    const cookie = cookieFrom(res, REFRESH_COOKIE);
    if (!cookie) throw new Error("no refresh cookie");
    return cookie.pair;
  }

  it("rotates the refresh token", async () => {
    const first = await loginCookie();
    const res = await request(app).post("/v1/auth/refresh").set("Cookie", first);
    expect(res.status).toBe(200);
    expect(sessionOf(res).accessToken).toBeTruthy();
    const second = cookieFrom(res, REFRESH_COOKIE)?.pair;
    expect(second).toBeDefined();
    expect(second).not.toBe(first);

    const tokens = await db.getRepository(RefreshToken).find({ order: { createdAt: "ASC" } });
    expect(tokens).toHaveLength(2);
    expect(tokens[0]?.revokedAt).not.toBeNull();
    expect(tokens[0]?.replacedById).toBe(tokens[1]?.id);
    expect(tokens[0]?.familyId).toBe(tokens[1]?.familyId);
  });

  it("detects reuse of an old token and ends the whole session family", async () => {
    const first = await loginCookie();
    const rotated = await request(app).post("/v1/auth/refresh").set("Cookie", first);
    const second = cookieFrom(rotated, REFRESH_COOKIE)?.pair ?? "";

    const reuse = await request(app).post("/v1/auth/refresh").set("Cookie", first);
    expect(reuse.status).toBe(401);

    const afterReuse = await request(app).post("/v1/auth/refresh").set("Cookie", second);
    expect(afterReuse.status).toBe(401);

    const alerts = await db
      .getRepository(AuditLog)
      .countBy({ action: "auth.refresh_reuse_detected" });
    expect(alerts).toBe(1);
  });

  it("ends the session after one hour without a refresh, and slides while the user is active", async () => {
    const first = await loginCookie();
    const [login] = await db.getRepository(RefreshToken).find();
    const minutesLeft = (login!.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(59);
    expect(minutesLeft).toBeLessThanOrEqual(60);

    const active = await request(app).post("/v1/auth/refresh").set("Cookie", first);
    expect(active.status).toBe(200);
    expect(cookieFrom(active, REFRESH_COOKIE)?.header).toMatch(/Expires=/);
    const second = cookieFrom(active, REFRESH_COOKIE)?.pair ?? "";

    await db
      .getRepository(RefreshToken)
      .update({ revokedAt: IsNull() }, { expiresAt: new Date(Date.now() - 1000) });
    const idle = await request(app).post("/v1/auth/refresh").set("Cookie", second);
    expect(idle.status).toBe(401);
  });

  it("never keeps one login alive for more than 14 days, even when active", async () => {
    const cookie = await loginCookie();
    await db.query(`UPDATE refresh_tokens SET created_at = now() - interval '14 days 1 minute'`);
    const res = await request(app).post("/v1/auth/refresh").set("Cookie", cookie);
    expect(res.status).toBe(401);
    expect(await db.getRepository(RefreshToken).countBy({ revokedAt: IsNull() })).toBe(0);
  });

  it("refuses refresh without a cookie", async () => {
    const res = await request(app).post("/v1/auth/refresh");
    expect(res.status).toBe(401);
  });

  it("logs out and the refresh token stops working", async () => {
    const cookie = await loginCookie();
    const out = await request(app).post("/v1/auth/logout").set("Cookie", cookie);
    expect(out.status).toBe(204);
    expect(cookieFrom(out, REFRESH_COOKIE)?.header).toMatch(/Expires=Thu, 01 Jan 1970/);

    const res = await request(app).post("/v1/auth/refresh").set("Cookie", cookie);
    expect(res.status).toBe(401);
  });
});

describe("refreshExpiry", () => {
  it("gives one idle hour, capped at 14 days after login", () => {
    const login = new Date("2026-12-01T00:00:00Z");
    const now = new Date("2026-12-05T10:00:00Z");
    expect(refreshExpiry(login, now).toISOString()).toBe("2026-12-05T11:00:00.000Z");
    const late = new Date("2026-12-14T23:30:00Z");
    expect(refreshExpiry(login, late).toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });
});
