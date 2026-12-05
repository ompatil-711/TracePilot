import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../auth/crypto.js";
import { Invite } from "../db/entities/invite.js";
import { User } from "../db/entities/user.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { testApp } from "../test/helpers.js";
import { createInviteCode, createOwner } from "./bootstrap.js";

const PASSWORD = "a-long-owner-password";
let db: DataSource;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
});

describe("createOwner", () => {
  it("creates one owner with a hashed password and no expiry", async () => {
    const owner = await createOwner(db, { email: "Om@Example.com", password: PASSWORD });
    expect(owner.email).toBe("om@example.com");
    expect(owner.role).toBe("owner");
    expect(owner.expiresAt).toBeNull();
    expect(owner.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("refuses a second owner", async () => {
    await createOwner(db, { email: "om@example.com", password: PASSWORD });
    await expect(
      createOwner(db, { email: "other@example.com", password: PASSWORD }),
    ).rejects.toThrow(/already exists/);
    expect(await db.getRepository(User).countBy({ role: "owner" })).toBe(1);
  });

  it("refuses a short password", async () => {
    await expect(createOwner(db, { email: "om@example.com", password: "short" })).rejects.toThrow();
  });
});

describe("createInviteCode", () => {
  it("needs an owner first", async () => {
    await expect(createInviteCode(db)).rejects.toThrow(/owner/);
  });

  it("stores only the hash, and the code works for one signup", async () => {
    await createOwner(db, { email: "om@example.com", password: PASSWORD });
    const { code, expiresAt } = await createInviteCode(db, { days: 3, aiAllowed: true });
    expect(code).toMatch(/^tpi_[A-Za-z0-9_-]{24}$/);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(2.9 * 24 * 60 * 60 * 1000);

    const stored = await db.getRepository(Invite).findOneByOrFail({ codeHash: sha256Hex(code) });
    expect(stored.aiAllowed).toBe(true);

    const app = testApp(db);
    const signup = (email: string) =>
      request(app).post("/v1/auth/signup").send({ inviteCode: code, email, password: PASSWORD });
    expect((await signup("tester@example.com")).status).toBe(201);
    expect((await signup("second@example.com")).status).toBe(400);
  });

  it("refuses more than 30 days", async () => {
    await createOwner(db, { email: "om@example.com", password: PASSWORD });
    await expect(createInviteCode(db, { days: 90 })).rejects.toThrow();
  });
});
