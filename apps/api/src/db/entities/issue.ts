import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";
import { Project } from "./project.js";

export const ISSUE_STATUSES = ["open", "resolved", "ignored"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

@Entity("issues")
@Unique("issues_project_id_fingerprint_key", ["projectId", "fingerprint"])
@Index("issues_project_id_status_last_seen_idx", ["projectId", "status", "lastSeen"])
@Check("issues_status_check", `"status" IN ('open', 'resolved', 'ignored')`)
@Check("issues_level_check", `"level" IN ('error', 'warning', 'info')`)
@Check("issues_event_count_check", `"event_count" >= 0`)
@Check("issues_embedding_model_check", `("embedding" IS NULL) = ("embedding_model" IS NULL)`)
@Index("issues_embedding_hnsw_idx", { synchronize: false })
export class Issue {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "project_id", type: "uuid" })
  projectId!: string;

  @ManyToOne(() => Project, { onDelete: "CASCADE" })
  @JoinColumn({ name: "project_id" })
  project?: Project;

  @Column({ type: "char", length: 64 })
  fingerprint!: string;

  @Column({ type: "varchar", length: 200 })
  title!: string;

  @Column({ type: "varchar", length: 200 })
  type!: string;

  @Column({ type: "varchar", length: 300, nullable: true })
  culprit!: string | null;

  @Column({ type: "varchar", length: 16 })
  level!: string;

  @Column({ type: "varchar", length: 16, default: "open" })
  status!: IssueStatus;

  @Column({ name: "first_seen", type: "timestamptz" })
  firstSeen!: Date;

  @Column({ name: "last_seen", type: "timestamptz" })
  lastSeen!: Date;

  @Column({ name: "event_count", type: "integer", default: 0 })
  eventCount!: number;

  @Column({ name: "resolved_at", type: "timestamptz", nullable: true })
  resolvedAt!: Date | null;

  @Column({ name: "reopened_count", type: "integer", default: 0 })
  reopenedCount!: number;

  @Column({ name: "resolution_note", type: "text", nullable: true })
  resolutionNote!: string | null;

  @Column({ type: "vector", length: 768, nullable: true, select: false })
  embedding?: string | null;

  @Column({ name: "embedding_model", type: "varchar", length: 100, nullable: true })
  embeddingModel!: string | null;

  @Column({ name: "embedding_hash", type: "char", length: 64, nullable: true })
  embeddingHash!: string | null;

  @Column({ name: "embedded_at", type: "timestamptz", nullable: true })
  embeddedAt!: Date | null;
}
