import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Project } from "./project.js";
import { User } from "./user.js";

@Entity("audit_log")
@Index("audit_log_project_id_created_at_idx", ["projectId", "createdAt"])
export class AuditLog {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "project_id", type: "uuid", nullable: true })
  projectId!: string | null;

  @ManyToOne(() => Project, { onDelete: "SET NULL" })
  @JoinColumn({ name: "project_id" })
  project?: Project | null;

  @Column({ name: "actor_id", type: "uuid", nullable: true })
  actorId!: string | null;

  @ManyToOne(() => User, { onDelete: "SET NULL" })
  @JoinColumn({ name: "actor_id" })
  actor?: User | null;

  @Column({ type: "varchar", length: 64 })
  action!: string;

  @Column({ name: "target_type", type: "varchar", length: 32, nullable: true })
  targetType!: string | null;

  @Column({ name: "target_id", type: "varchar", length: 64, nullable: true })
  targetId!: string | null;

  @Column({ name: "ip_hash", type: "varchar", length: 64, nullable: true })
  ipHash!: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
