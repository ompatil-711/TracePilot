import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

export const USER_ROLES = ["owner", "tester"] as const;
export type UserRole = (typeof USER_ROLES)[number];

@Entity("users")
@Check("users_role_check", `"role" IN ('owner', 'tester')`)
@Check("users_email_lowercase_check", `"email" = lower("email")`)
export class User {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 254, unique: true })
  email!: string;

  @Column({ name: "password_hash", type: "text" })
  passwordHash!: string;

  @Column({ type: "varchar", length: 16 })
  role!: UserRole;

  @Column({ name: "ai_allowed", type: "boolean", default: false })
  aiAllowed!: boolean;

  @Column({ name: "ai_consent_at", type: "timestamptz", nullable: true })
  aiConsentAt!: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "last_login_at", type: "timestamptz", nullable: true })
  lastLoginAt!: Date | null;

  @Column({ name: "expires_at", type: "timestamptz", nullable: true })
  expiresAt!: Date | null;
}
