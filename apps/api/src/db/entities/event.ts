import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";
import { Issue } from "./issue.js";
import { Project } from "./project.js";

export interface StoredFrame {
  file: string;
  function?: string;
  line?: number;
  column?: number;
  inApp?: boolean;
}

@Entity("events")
@Unique("events_project_id_event_id_key", ["projectId", "eventId"])
@Index("events_issue_id_occurred_at_idx", ["issueId", "occurredAt"])
@Index("events_project_id_occurred_at_idx", ["projectId", "occurredAt"])
export class ErrorEvent {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "project_id", type: "uuid" })
  projectId!: string;

  @ManyToOne(() => Project, { onDelete: "CASCADE" })
  @JoinColumn({ name: "project_id" })
  project?: Project;

  @Column({ name: "issue_id", type: "uuid" })
  issueId!: string;

  @ManyToOne(() => Issue, { onDelete: "CASCADE" })
  @JoinColumn({ name: "issue_id" })
  issue?: Issue;

  @Column({ name: "event_id", type: "uuid" })
  eventId!: string;

  @Column({ name: "occurred_at", type: "timestamptz" })
  occurredAt!: Date;

  @Column({ name: "received_at", type: "timestamptz", default: () => "now()" })
  receivedAt!: Date;

  @Column({ type: "varchar", length: 16 })
  level!: string;

  @Column({ type: "text" })
  message!: string;

  @Column({ type: "jsonb", nullable: true })
  stack!: StoredFrame[] | null;

  @Column({ type: "jsonb", nullable: true })
  context!: Record<string, unknown> | null;

  @Column({ type: "jsonb", nullable: true })
  tags!: Record<string, string> | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  service!: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  environment!: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  release!: string | null;

  @Column({ type: "boolean", default: false })
  pruned!: boolean;
}
