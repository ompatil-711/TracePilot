import { ApiError, NETWORK_ERROR } from "../lib/api";
import type { Issue } from "../lib/endpoints";

export type DemoProblemKind =
  "no-session" | "off" | "not-ready" | "rate-limited" | "daily-limit" | "network" | "unknown";

export interface DemoProblem {
  kind: DemoProblemKind;
  message: string;
}

const MESSAGES: Record<Exclude<DemoProblemKind, "unknown">, string> = {
  "no-session": "Your demo session has ended. Start a new one to keep going.",
  off: "The demo is switched off right now. Please try again later.",
  "not-ready": "The demo is still getting ready. Try again in a few seconds.",
  "rate-limited": "You have used your runs for now. More open up within ten minutes.",
  "daily-limit": "The demo has used today's event budget. Please come back tomorrow.",
  network: "Could not reach TracePilot. Check your connection and try again.",
};

const CODES: Record<string, Exclude<DemoProblemKind, "unknown">> = {
  DEMO_SESSION_REQUIRED: "no-session",
  DEMO_OFF: "off",
  DEMO_NOT_READY: "not-ready",
  RATE_LIMITED: "rate-limited",
  DEMO_DAILY_LIMIT: "daily-limit",
  [NETWORK_ERROR]: "network",
};

export function demoProblem(error: unknown): DemoProblem {
  if (error instanceof ApiError) {
    const kind = CODES[error.code];
    if (kind) return { kind, message: MESSAGES[kind] };
    return { kind: "unknown", message: error.message };
  }
  return { kind: "unknown", message: "Something went wrong. Please try again." };
}

export type Baseline = ReadonlyMap<string, number>;

export function takeBaseline(issues: readonly Issue[] | undefined): Baseline {
  return new Map((issues ?? []).map((issue) => [issue.id, issue.eventCount]));
}

export type IssueChange = { kind: "new" } | { kind: "more"; by: number } | null;

export function changeOf(baseline: Baseline | null, issue: Issue): IssueChange {
  if (!baseline) return null;
  const before = baseline.get(issue.id);
  if (before === undefined) return { kind: "new" };
  const by = issue.eventCount - before;
  return by > 0 ? { kind: "more", by } : null;
}

export function timeAgo(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}
