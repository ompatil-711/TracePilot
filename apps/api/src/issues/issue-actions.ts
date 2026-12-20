import type { DataSource } from "typeorm";
import { z } from "zod";
import { writeAudit } from "../audit/audit.js";
import { IssueNote, NOTE_MAX_LENGTH, type NoteKind } from "../db/entities/issue-note.js";
import { ISSUE_STATUSES, Issue, type IssueStatus } from "../db/entities/issue.js";
import { notFound } from "../http/errors.js";
import { toIssueView } from "./issue-queries.js";

export const DEMO_NOTE_MAX_LENGTH = 500;

export function hasControlChars(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) return true;
  }
  return false;
}

export function noteBody(max: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !hasControlChars(text), "Notes cannot contain control characters");
}

export function statusChangeSchema(maxNote = NOTE_MAX_LENGTH) {
  return z.object({ status: z.enum(ISSUE_STATUSES), note: noteBody(maxNote).optional() }).strict();
}

export function noteSchema(maxNote = NOTE_MAX_LENGTH) {
  return z.object({ body: noteBody(maxNote) }).strict();
}

export type Actor =
  | { kind: "member"; userId: string; ipHash?: string | null }
  | { kind: "demo"; ipHash: string | null };

const AUDIT_ACTION: Record<IssueStatus, string> = {
  open: "issue.reopened",
  resolved: "issue.resolved",
  ignored: "issue.ignored",
};

function auditActor(actor: Actor) {
  return {
    actorId: actor.kind === "member" ? actor.userId : null,
    ipHash: actor.ipHash ?? null,
  };
}

function newNote(
  projectId: string,
  issueId: string,
  actor: Actor,
  kind: NoteKind,
  body: string,
): Partial<IssueNote> {
  return {
    projectId,
    issueId,
    userId: actor.kind === "member" ? actor.userId : null,
    author: actor.kind,
    kind,
    body,
  };
}

export async function changeStatus(
  db: DataSource,
  projectId: string,
  issueId: string,
  actor: Actor,
  change: { status: IssueStatus; note?: string | undefined },
  now = new Date(),
) {
  return db.transaction(async (manager) => {
    const issue = await manager.getRepository(Issue).findOne({
      where: { id: issueId, projectId },
      lock: { mode: "pessimistic_write" },
    });
    if (!issue) throw notFound("Issue not found");

    const statusChanged = issue.status !== change.status;
    if (!statusChanged && !change.note) return { issue: toIssueView(issue), changed: false };

    if (statusChanged) {
      issue.status = change.status;
      issue.resolvedAt = change.status === "resolved" ? now : null;
    }
    if (change.status === "resolved" && change.note) issue.resolutionNote = change.note;
    await manager.getRepository(Issue).save(issue);

    if (change.note) {
      const kind: NoteKind = change.status === "resolved" ? "resolution" : "comment";
      await manager.insert(IssueNote, newNote(projectId, issueId, actor, kind, change.note));
    }
    if (statusChanged) {
      await writeAudit(manager, {
        action: AUDIT_ACTION[change.status],
        projectId,
        targetType: "issue",
        targetId: issueId,
        ...auditActor(actor),
      });
    }
    if (!statusChanged && change.note) {
      await writeAudit(manager, {
        action: "issue.note_added",
        projectId,
        targetType: "issue",
        targetId: issueId,
        ...auditActor(actor),
      });
    }
    return { issue: toIssueView(issue), changed: statusChanged };
  });
}

export async function addNote(
  db: DataSource,
  projectId: string,
  issueId: string,
  actor: Actor,
  body: string,
) {
  return db.transaction(async (manager) => {
    const exists = await manager.getRepository(Issue).existsBy({ id: issueId, projectId });
    if (!exists) throw notFound("Issue not found");
    const note = await manager
      .getRepository(IssueNote)
      .save(newNote(projectId, issueId, actor, "comment", body));
    await writeAudit(manager, {
      action: "issue.note_added",
      projectId,
      targetType: "issue",
      targetId: issueId,
      ...auditActor(actor),
    });
    return note;
  });
}
