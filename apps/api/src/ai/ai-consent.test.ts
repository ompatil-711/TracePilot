import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditLog } from "../db/entities/audit-log.js";
import { User } from "../db/entities/user.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createInvite, createUser, errorOf, loginToken, testApp } from "../test/helpers.js";

const PASSWORD = "a-long-enough-password";
const CONSENT = {
  adult: true,
  outsideRestrictedRegions: true,
  testDataOnly: true,
  googleMayUseData: true,
};

let db: DataSource;
let app: ReturnType<typeof testApp>;
let owner: User;
let ownerToken: string;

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
  owner = await createUser(db, { email: "owner@example.com", password: PASSWORD });
  ownerToken = await loginToken(app, "owner@example.com", PASSWORD);
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function signupTester(aiAllowed: boolean, email = "t@example.com") {
  const code = `code-${email}`;
  await createInvite(db, { code, createdById: owner.id, aiAllowed });
  const res = await request(app)
    .post("/v1/auth/signup")
    .send({ inviteCode: code, email, password: PASSWORD });
  expect(res.status).toBe(201);
  const body = res.body as { accessToken: string; user: { id: string } };
  return { id: body.user.id, token: body.accessToken };
}

const aiOf = (res: { body: unknown }) =>
  (res.body as { ai: { status: string; allowed: boolean; consentAt: string | null } }).ai;

describe("AI status", () => {
  it("is off by default for a tester, and always available for the owner", async () => {
    const tester = await signupTester(false);
    const mine = await request(app).get("/v1/me").set(auth(tester.token));
    expect(aiOf(mine)).toEqual({ status: "not_allowed", allowed: false, consentAt: null });
    const owners = await request(app).get("/v1/me/ai").set(auth(ownerToken));
    expect(aiOf(owners).status).toBe("available");
  });

  it("follows the invite, and asks for consent first", async () => {
    const tester = await signupTester(true);
    const res = await request(app).get("/v1/me/ai").set(auth(tester.token));
    expect(aiOf(res)).toEqual({ status: "needs_consent", allowed: true, consentAt: null });
  });

  it("shows switched off when the tester AI switch is off", async () => {
    const tester = await signupTester(true);
    await request(app).post("/v1/me/ai-consent").set(auth(tester.token)).send(CONSENT);
    const off = testApp(db, { testerAiEnabled: false });
    const res = await request(off).get("/v1/me/ai").set(auth(tester.token));
    expect(aiOf(res).status).toBe("switched_off");
  });

  it("needs a login", async () => {
    expect((await request(app).get("/v1/me/ai")).status).toBe(401);
    expect((await request(app).post("/v1/me/ai-consent").send(CONSENT)).status).toBe(401);
  });
});

describe("giving and withdrawing consent", () => {
  it("records consent once, with an audit row, and makes AI available", async () => {
    const tester = await signupTester(true);
    const first = await request(app)
      .post("/v1/me/ai-consent")
      .set(auth(tester.token))
      .send(CONSENT);
    expect(first.status).toBe(200);
    expect(aiOf(first).status).toBe("available");
    const again = await request(app)
      .post("/v1/me/ai-consent")
      .set(auth(tester.token))
      .send(CONSENT);
    expect(aiOf(again).consentAt).toBe(aiOf(first).consentAt);
    expect(await db.getRepository(AuditLog).countBy({ action: "ai.consent_given" })).toBe(1);
  });

  it.each(Object.keys(CONSENT))("needs %s to be ticked", async (field) => {
    const tester = await signupTester(true);
    const res = await request(app)
      .post("/v1/me/ai-consent")
      .set(auth(tester.token))
      .send({ ...CONSENT, [field]: false });
    expect(res.status).toBe(400);
    const stored = await db.getRepository(User).findOneByOrFail({ id: tester.id });
    expect(stored.aiConsentAt).toBeNull();
  });

  it("refuses extra fields and a tester without AI permission", async () => {
    const tester = await signupTester(false);
    const extra = await request(app)
      .post("/v1/me/ai-consent")
      .set(auth(tester.token))
      .send({ ...CONSENT, aiAllowed: true });
    expect(extra.status).toBe(400);
    const refused = await request(app)
      .post("/v1/me/ai-consent")
      .set(auth(tester.token))
      .send(CONSENT);
    expect(refused.status).toBe(403);
    expect(errorOf(refused).code).toBe("AI_NOT_ALLOWED");
  });

  it("does not ask the owner for consent", async () => {
    const res = await request(app).post("/v1/me/ai-consent").set(auth(ownerToken)).send(CONSENT);
    expect(res.status).toBe(409);
  });

  it("withdraws consent", async () => {
    const tester = await signupTester(true);
    await request(app).post("/v1/me/ai-consent").set(auth(tester.token)).send(CONSENT);
    const res = await request(app).delete("/v1/me/ai-consent").set(auth(tester.token));
    expect(aiOf(res).status).toBe("needs_consent");
    const stored = await db.getRepository(User).findOneByOrFail({ id: tester.id });
    expect(stored.aiConsentAt).toBeNull();
    expect(await db.getRepository(AuditLog).countBy({ action: "ai.consent_withdrawn" })).toBe(1);
  });
});

describe("PATCH /v1/admin/testers/:userId", () => {
  const setAi = (id: string, aiAllowed: unknown, token = ownerToken) =>
    request(app).patch(`/v1/admin/testers/${id}`).set(auth(token)).send({ aiAllowed });

  it("lets the owner allow AI, and removing it also clears consent", async () => {
    const tester = await signupTester(false);
    const allowed = await setAi(tester.id, true);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toMatchObject({ tester: { id: tester.id, aiAllowed: true } });
    await request(app).post("/v1/me/ai-consent").set(auth(tester.token)).send(CONSENT);

    const removed = await setAi(tester.id, false);
    expect(removed.body).toMatchObject({ tester: { aiAllowed: false, aiConsentAt: null } });
    const stored = await db.getRepository(User).findOneByOrFail({ id: tester.id });
    expect(stored.aiConsentAt).toBeNull();
    const actions = (await db.getRepository(AuditLog).findBy({ targetId: tester.id })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(expect.arrayContaining(["tester.ai_allowed", "tester.ai_removed"]));
  });

  it("refuses testers, bad bodies, unknown ids and the owner's own account", async () => {
    const tester = await signupTester(false);
    expect((await setAi(tester.id, true, tester.token)).status).toBe(403);
    expect((await setAi(tester.id, "yes")).status).toBe(400);
    expect((await setAi(owner.id, true)).status).toBe(404);
    const stored = await db.getRepository(User).findOneByOrFail({ id: tester.id });
    expect(stored.aiAllowed).toBe(false);
  });
});
