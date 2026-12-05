import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { User } from "./user.js";

export const PROJECT_KINDS = ["owner", "demo", "tester"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

@Entity("projects")
@Check("projects_kind_check", `"kind" IN ('owner', 'demo', 'tester')`)
@Check("projects_retention_days_check", `"retention_days" BETWEEN 1 AND 90`)
export class Project {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 100 })
  name!: string;

  @Column({ type: "varchar", length: 100, unique: true })
  slug!: string;

  @Column({ type: "varchar", length: 16 })
  kind!: ProjectKind;

  @Column({ name: "retention_days", type: "integer", default: 30 })
  retentionDays!: number;

  @Column({ name: "created_by", type: "uuid", nullable: true })
  createdById!: string | null;

  @ManyToOne(() => User, { onDelete: "SET NULL" })
  @JoinColumn({ name: "created_by" })
  createdBy?: User | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
