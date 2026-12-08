import { demoProblem } from "../demo/demo-logic";
import { ApiError } from "../lib/api";
import type { IssueNote, IssueStatus } from "../lib/endpoints";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dateLabels(count: number, now: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const age = count - 1 - index;
    if (age === 0) return "Today";
    return new Date(now - age * DAY_MS).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  });
}

export interface StatusAction {
  status: IssueStatus;
  label: string;
  done: string;
}

export function statusActions(status: IssueStatus): StatusAction[] {
  if (status === "open") {
    return [
      {
        status: "resolved",
        label: "Resolve",
        done: "Marked as resolved. It reopens if the error comes back.",
      },
      { status: "ignored", label: "Ignore", done: "Ignored. New events will not reopen it." },
    ];
  }
  return [
    {
      status: "open",
      label: status === "ignored" ? "Stop ignoring" : "Reopen",
      done: "Reopened.",
    },
  ];
}

function hasControlChars(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) return true;
  }
  return false;
}

export function noteProblem(text: string, max: number, optional = false): string | null {
  const body = text.trim();
  if (!body) return optional ? null : "Write something first.";
  if (body.length > max) return `Keep it to ${max} characters.`;
  if (hasControlChars(body)) return "Remove the special control characters.";
  return null;
}

export function actionProblem(error: unknown): string {
  const problem = demoProblem(error);
  if (
    (problem.kind === "unknown" || problem.kind === "rate-limited") &&
    error instanceof ApiError
  ) {
    return error.message;
  }
  return problem.message;
}

export function noteAuthor(note: IssueNote): string {
  const who = note.author === "demo" ? "Demo visitor" : "Team member";
  return note.mine ? `${who} (you)` : who;
}
