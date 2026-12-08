import {
  Check,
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
import { User } from "./user.js";

export const NOTE_KINDS = ["comment", "resolution"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_AUTHORS = ["member", "demo"] as const;
export type NoteAuthor = (typeof NOTE_AUTHORS)[number];
export const NOTE_MAX_LENGTH = 2000;

@Entity("issue_notes")
@Index("issue_notes_issue_id_created_at_idx", ["issueId", "createdAt"])
@Check("issue_notes_kind_check", `"kind" IN ('comment', 'resolution')`)
@Check("issue_notes_author_check", `"author" IN ('member', 'demo')`)
@Check("issue_notes_body_check", `char_length("body") BETWEEN 1 AND 2000`)
export class IssueNote {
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

  @Column({ name: "user_id", type: "uuid", nullable: true })
  userId!: string | null;

  @ManyToOne(() => User, { onDelete: "SET NULL" })
  @JoinColumn({ name: "user_id" })
  user?: User | null;

  @Column({ type: "varchar", length: 16 })
  author!: NoteAuthor;

  @Column({ type: "varchar", length: 16 })
  kind!: NoteKind;

  @Column({ type: "text" })
  body!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
