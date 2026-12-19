import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Issue } from "./issue.js";
import { Project } from "./project.js";

@Entity("ai_explanations")
@Index("ai_explanations_issue_id_created_at_idx", ["issueId", "createdAt"])
@Index("ai_explanations_issue_id_input_hash_key", ["issueId", "inputHash"], { unique: true })
export class AiExplanation {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "project_id", type: "uuid" })
  projectId!: string;

  @ManyToOne(() => Project, { onDelete: "CASCADE" })
  @JoinColumn({ name: "project_id", foreignKeyConstraintName: "ai_explanations_project_id_fkey" })
  project?: Project;

  @Column({ name: "issue_id", type: "uuid" })
  issueId!: string;

  @ManyToOne(() => Issue, { onDelete: "CASCADE" })
  @JoinColumn({ name: "issue_id", foreignKeyConstraintName: "ai_explanations_issue_id_fkey" })
  issue?: Issue;

  @Column({ type: "varchar", length: 100 })
  model!: string;

  @Column({ name: "prompt_version", type: "varchar", length: 32 })
  promptVersion!: string;

  @Column({ name: "input_hash", type: "char", length: 64 })
  inputHash!: string;

  @Column({ type: "jsonb" })
  response!: unknown;

  @Column({ name: "evidence_issue_ids", type: "uuid", array: true, default: () => "'{}'" })
  evidenceIssueIds!: string[];

  @Column({ type: "boolean", default: false })
  pregenerated!: boolean;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
