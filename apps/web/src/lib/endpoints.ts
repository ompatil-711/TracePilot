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

export interface SimilarIssue {
  id: string;
  title: string;
  type: string;
  culprit: string | null;
  level: string;
  status: IssueStatus;
  lastSeen: string;
  eventCount: number;
  similarity: number;
  resolution: string | null;
}

export interface SimilarResult {
  embedded: boolean;
  minSimilarity: number;
  similar: SimilarIssue[];
}

export type ExplainAvailability =
  "available" | "off" | "demo" | "missing" | "not_allowed" | "needs_consent" | "switched_off";

export interface Explanation {
  basis: "past_issues" | "generic";
  summary: string;
  likelyCause: string;
  suggestedFixes: string[];
  confidence: "low" | "medium" | "high";
  citations: { issueId: string; title: string; why: string }[];
}

export interface ExplanationView {
  id: string;
  model: string;
  promptVersion: string;
  pregenerated: boolean;
  createdAt: string;
  explanation: Explanation;
}

export interface ExplainState {
  availability: ExplainAvailability;
  explanation: ExplanationView | null;
  stale: boolean;
}

export interface ExplainResult {
  explanation: ExplanationView;
  cached: boolean;
  droppedCitations: number;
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
  similar: (issueId: string) =>
    apiRequest<SimilarResult>(`/v1/demo/issues/${encodeURIComponent(issueId)}/similar`),
  explainState: (issueId: string) =>
    apiRequest<ExplainState>(`/v1/demo/issues/${encodeURIComponent(issueId)}/explain`),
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

export type UserRole = "owner" | "tester";
export type ProjectRole = "owner" | "member" | "viewer";

export interface PublicUser {
  id: string;
  email: string;
  role: UserRole;
  aiAllowed: boolean;
  expiresAt: string | null;
}

export interface AuthSession {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: PublicUser;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  kind: "owner" | "tester" | "demo";
  retentionDays: number;
  createdAt: string;
  role: ProjectRole;
}

export type AiStatus = "available" | "needs_consent" | "not_allowed" | "switched_off";

export interface AiAccess {
  status: AiStatus;
  allowed: boolean;
  consentAt: string | null;
}

export interface AiConsent {
  adult: true;
  outsideRestrictedRegions: true;
  testDataOnly: true;
  googleMayUseData: true;
}

export interface Me {
  user: PublicUser;
  ai: AiAccess;
  projects: Project[];
}

export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedKey {
  key: string;
  apiKey: ApiKeyView;
}

const authed = { auth: true } as const;

export const authApi = {
  login: (body: { email: string; password: string }) =>
    apiRequest<AuthSession>("/v1/auth/login", { method: "POST", body }),
  signup: (body: { inviteCode: string; email: string; password: string }) =>
    apiRequest<AuthSession>("/v1/auth/signup", { method: "POST", body }),
  logout: () => apiRequest<void>("/v1/auth/logout", { method: "POST" }),
  me: () => apiRequest<Me>("/v1/me", authed),
};

export const aiApi = {
  access: () => apiRequest<{ ai: AiAccess }>("/v1/me/ai", authed),
  consent: (body: AiConsent) =>
    apiRequest<{ ai: AiAccess }>("/v1/me/ai-consent", { ...authed, method: "POST", body }),
  withdraw: () =>
    apiRequest<{ ai: AiAccess }>("/v1/me/ai-consent", { ...authed, method: "DELETE" }),
};

function projectPath(projectId: string, rest = ""): string {
  return `/v1/projects/${encodeURIComponent(projectId)}${rest}`;
}

export const projectsApi = {
  list: () => apiRequest<{ projects: Project[] }>("/v1/projects", authed),
  create: (name: string) =>
    apiRequest<{ project: Project }>("/v1/projects", { ...authed, method: "POST", body: { name } }),
  get: (projectId: string) => apiRequest<{ project: Project }>(projectPath(projectId), authed),
  rename: (projectId: string, name: string) =>
    apiRequest<{ project: Project }>(projectPath(projectId), {
      ...authed,
      method: "PATCH",
      body: { name },
    }),
  remove: (projectId: string) =>
    apiRequest<void>(projectPath(projectId), { ...authed, method: "DELETE" }),
  stats: (projectId: string) => apiRequest<ProjectStats>(projectPath(projectId, "/stats"), authed),
  issues: (projectId: string, query?: IssueQuery) =>
    apiRequest<IssuePage>(projectPath(projectId, `/issues${issueQueryString(query)}`), authed),
  issue: (projectId: string, issueId: string) =>
    apiRequest<IssueDetail>(
      projectPath(projectId, `/issues/${encodeURIComponent(issueId)}`),
      authed,
    ),
  similar: (projectId: string, issueId: string) =>
    apiRequest<SimilarResult>(
      projectPath(projectId, `/issues/${encodeURIComponent(issueId)}/similar`),
      authed,
    ),
  explainState: (projectId: string, issueId: string) =>
    apiRequest<ExplainState>(
      projectPath(projectId, `/issues/${encodeURIComponent(issueId)}/explain`),
      authed,
    ),
  explain: (projectId: string, issueId: string) =>
    apiRequest<ExplainResult>(
      projectPath(projectId, `/issues/${encodeURIComponent(issueId)}/explain`),
      { ...authed, method: "POST" },
    ),
  setStatus: (projectId: string, issueId: string, change: StatusChange) =>
    apiRequest<{ issue: Issue }>(projectPath(projectId, `/issues/${encodeURIComponent(issueId)}`), {
      ...authed,
      method: "PATCH",
      body: change,
    }),
  addNote: (projectId: string, issueId: string, body: string) =>
    apiRequest<{ note: IssueNote }>(
      projectPath(projectId, `/issues/${encodeURIComponent(issueId)}/notes`),
      { ...authed, method: "POST", body: { body } },
    ),
  keys: (projectId: string) =>
    apiRequest<{ keys: ApiKeyView[] }>(projectPath(projectId, "/keys"), authed),
  createKey: (projectId: string, name: string) =>
    apiRequest<CreatedKey>(projectPath(projectId, "/keys"), {
      ...authed,
      method: "POST",
      body: { name },
    }),
  revokeKey: (projectId: string, keyId: string) =>
    apiRequest<void>(projectPath(projectId, `/keys/${encodeURIComponent(keyId)}`), {
      ...authed,
      method: "DELETE",
    }),
};

export type SwitchName = "demo" | "tester_signup" | "tester_ingest" | "tester_ai";

export interface AdminSwitch {
  name: SwitchName;
  enabled: boolean;
  locked: boolean;
  updatedAt: string | null;
}

export interface AdminInvite {
  id: string;
  status: "unused" | "used" | "expired";
  aiAllowed: boolean;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
}

export interface AdminTester {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string | null;
  lastLoginAt: string | null;
  aiAllowed: boolean;
  aiConsentAt: string | null;
  projects: number;
  eventsToday: number;
}

export interface AdminUsage {
  day: string;
  testers: { events: number; limit: number };
  projects: { id: string; name: string; kind: Project["kind"]; events: number; limit: number }[];
}

export interface AdminQueue {
  counts: { waiting: number; active: number; delayed: number; failed: number; completed: number };
  failed: {
    id: string | null;
    projectId: string;
    attempts: number;
    failedAt: string | null;
    reason: string;
  }[];
}

export interface CreatedInvite {
  code: string;
  expiresAt: string;
}

export const adminApi = {
  switches: () => apiRequest<{ switches: AdminSwitch[] }>("/v1/admin/switches", authed),
  setSwitch: (name: SwitchName, enabled: boolean) =>
    apiRequest<{ switch: AdminSwitch }>("/v1/admin/switches", {
      ...authed,
      method: "PATCH",
      body: { name, enabled },
    }),
  usage: () => apiRequest<AdminUsage>("/v1/admin/usage", authed),
  queue: () => apiRequest<AdminQueue>("/v1/admin/queue", authed),
  testers: () => apiRequest<{ testers: AdminTester[] }>("/v1/admin/testers", authed),
  invites: () => apiRequest<{ invites: AdminInvite[] }>("/v1/admin/invites", authed),
  createInvite: (days: number, aiAllowed = false) =>
    apiRequest<CreatedInvite>("/v1/admin/invites", {
      ...authed,
      method: "POST",
      body: { days, aiAllowed },
    }),
  setTesterAi: (userId: string, aiAllowed: boolean) =>
    apiRequest<{ tester: AdminTester }>(`/v1/admin/testers/${encodeURIComponent(userId)}`, {
      ...authed,
      method: "PATCH",
      body: { aiAllowed },
    }),
  deleteTester: (userId: string) =>
    apiRequest<void>(`/v1/admin/testers/${encodeURIComponent(userId)}`, {
      ...authed,
      method: "DELETE",
    }),
  cancelInvite: (inviteId: string) =>
    apiRequest<void>(`/v1/admin/invites/${encodeURIComponent(inviteId)}`, {
      ...authed,
      method: "DELETE",
    }),
};
