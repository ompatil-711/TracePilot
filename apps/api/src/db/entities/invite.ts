import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { User } from "./user.js";

@Entity("invites")
export class Invite {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "code_hash", type: "varchar", length: 64, unique: true })
  codeHash!: string;

  @Column({ name: "created_by", type: "uuid" })
  createdById!: string;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "created_by" })
  createdBy?: User;

  @Column({ name: "ai_allowed", type: "boolean", default: false })
  aiAllowed!: boolean;

  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;

  @Column({ name: "used_at", type: "timestamptz", nullable: true })
  usedAt!: Date | null;

  @Column({ name: "used_by", type: "uuid", nullable: true })
  usedById!: string | null;

  @ManyToOne(() => User, { onDelete: "SET NULL" })
  @JoinColumn({ name: "used_by" })
  usedBy?: User | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
