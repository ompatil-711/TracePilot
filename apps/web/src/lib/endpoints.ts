import { apiRequest } from "./api";

export type IssueStatus = "open" | "resolved" | "ignored";

export interface Issue {
  id: string;
  title: string;
  type: string;
  culprit: string | null;
  level: string;
  status: IssueStatus;
  eventCount: number;
  firstSeen: string;
  lastSeen: string;
  resolvedAt: string | null;
  reopenedCount: number;
}

export type IssueLevel = "error" | "warning" | "info";
export type IssueSort = "last_seen" | "first_seen" | "events";

export interface ListIssue extends Issue {
  trend: number[];
}

export interface IssuePage {
  issues: ListIssue[];
  nextCursor: string | null;
}

export interface IssueQuery {
  status?: IssueStatus | "all";
  level?: IssueLevel;
  release?: string;
  q?: string;
  sort?: IssueSort;
  cursor?: string;
  limit?: number;
}

export interface LevelCounts {
  error: number;
  warning: number;
  info: number;
}

export interface ProjectStats {
  generatedAt: string;
  daily: LevelCounts[];
  totals: {
    openIssues: number;
    resolvedIssues: number;
    ignoredIssues: number;
    newIssues7d: number;
    events24h: number;
    events7d: number;
  };
  releases: { release: string; events: number; lastSeen: string }[];
}

export interface IssueNote {
  id: string;
  kind: "comment" | "resolution";
  body: string;
  author: "member" | "demo";
  mine: boolean;
  createdAt: string;
}

export function issueQueryString(query: IssueQuery = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "" || value === null) continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export interface StackFrame {
  file: string;
  function?: string;
  line?: number;
  column?: number;
  inApp?: boolean;
}

export interface IssueEvent {
  id: string;
  eventId: string;
  occurredAt: string;
  level: string;
  message: string;
  stack: StackFrame[];
  context: Record<string, unknown>;
  tags: Record<string, string>;
  service: string | null;
  environment: string | null;
  release: string | null;
}

export interface EventSummary {
  id: string;
  occurredAt: string;
  message: string;
  release: string | null;
}

export interface IssueDetail {
  issue: Issue;
  timeline?: number[];
  releases?: string[];
  notes?: IssueNote[];
  latestEvent: IssueEvent | null;
  recentEvents: EventSummary[];
}

export interface StatusChange {
  status: IssueStatus;
  note?: string;
}

export interface DemoSession {
  projectId: string;
  expiresAt: string;
  triggersLeft?: number;
}

export interface Scenario {
  id: string;
  title: string;
  description: string;
  notice: string;
  events: number;
}

export interface TriggerResult {
  scenario: string;
  events: number;
  delivered: boolean;
}

export const api = {
  health: (signal?: AbortSignal) => apiRequest<{ status: string }>("/health", { signal }),
  ready: (signal?: AbortSignal) => apiRequest<{ status: string }>("/ready", { signal }),
};

export const demoApi = {
  startSession: () => apiRequest<DemoSession>("/v1/demo/session", { method: "POST" }),
  session: () => apiRequest<DemoSession>("/v1/demo/session"),
  endSession: () => apiRequest<void>("/v1/demo/session", { method: "DELETE" }),
  scenarios: () => apiRequest<{ scenarios: Scenario[] }>("/v1/demo/scenarios"),
  trigger: (id: string) =>
    apiRequest<TriggerResult>(`/v1/demo/scenarios/${encodeURIComponent(id)}/trigger`, {
      method: "POST",
    }),
  issues: (query?: IssueQuery) =>
    apiRequest<IssuePage>(`/v1/demo/issues${issueQueryString(query)}`),
  stats: () => apiRequest<ProjectStats>("/v1/demo/stats"),
  issue: (issueId: string) =>
    apiRequest<IssueDetail>(`/v1/demo/issues/${encodeURIComponent(issueId)}`),
  setStatus: (issueId: string, change: StatusChange) =>
    apiRequest<{ issue: Issue }>(`/v1/demo/issues/${encodeURIComponent(issueId)}`, {
      method: "PATCH",
      body: change,
    }),
  addNote: (issueId: string, body: string) =>
    apiRequest<{ note: IssueNote }>(`/v1/demo/issues/${encodeURIComponent(issueId)}/notes`, {
      method: "POST",
      body: { body },
    }),
};
