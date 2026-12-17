import { randomBytes } from "node:crypto";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { writeAudit } from "../audit/audit.js";
import { hashPassword, sha256Hex } from "../auth/crypto.js";
import { Invite } from "../db/entities/invite.js";
import { User } from "../db/entities/user.js";

export const ownerSchema = z.object({
  email: z.email().max(254).trim().toLowerCase(),
  password: z.string().min(12).max(128),
});

export const inviteSchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
  aiAllowed: z.boolean().default(false),
});

export async function createOwner(
  db: DataSource,
  input: z.input<typeof ownerSchema>,
): Promise<User> {
  const { email, password } = ownerSchema.parse(input);
  const passwordHash = await hashPassword(password);

  return db.transaction(async (manager) => {
    await manager.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
    if (await manager.existsBy(User, { role: "owner" })) {
      throw new Error("An owner account already exists");
    }
    if (await manager.existsBy(User, { email })) {
      throw new Error("An account with this email already exists");
    }
    const owner = manager.create(User, {
      email,
      passwordHash,
      role: "owner",
      aiAllowed: true,
      aiConsentAt: null,
      lastLoginAt: null,
      expiresAt: null,
    });
    await manager.save(owner);
    await writeAudit(manager, { action: "owner.created", actorId: owner.id });
    return owner;
  });
}

export async function createInviteCode(
  db: DataSource,
  input: z.input<typeof inviteSchema> = {},
): Promise<{ code: string; expiresAt: Date }> {
  const { days, aiAllowed } = inviteSchema.parse(input);
  const owner = await db.getRepository(User).findOneBy({ role: "owner" });
  if (!owner) throw new Error("Create the owner account first");

  const code = `tpi_${randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await db.transaction(async (manager) => {
    const invite = manager.create(Invite, {
      codeHash: sha256Hex(code),
      createdById: owner.id,
      aiAllowed,
      expiresAt,
      usedAt: null,
      usedById: null,
    });
    await manager.save(invite);
    await writeAudit(manager, {
      action: "invite.created",
      actorId: owner.id,
      targetType: "invite",
      targetId: invite.id,
    });
  });
  return { code, expiresAt };
}
