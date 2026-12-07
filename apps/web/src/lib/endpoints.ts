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
  latestEvent: IssueEvent | null;
  recentEvents: EventSummary[];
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
  issues: () => apiRequest<{ issues: Issue[] }>("/v1/demo/issues"),
  issue: (issueId: string) =>
    apiRequest<IssueDetail>(`/v1/demo/issues/${encodeURIComponent(issueId)}`),
};
