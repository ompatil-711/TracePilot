export const ACCESS_LEVELS = [
  "public",
  "api_key",
  "demo",
  "signed_in",
  "site_owner",
  "project_viewer",
  "project_member",
  "project_owner",
] as const;
export type Access = (typeof ACCESS_LEVELS)[number];

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface RoutePolicy {
  method: HttpMethod;
  path: string;
  access: Access;
  why: string;
  audit?: readonly string[];
  noAudit?: string;
}

export const ACCESS_MEANING: Record<Access, string> = {
  public: "Anyone. Rate limited where it matters.",
  api_key: "A valid, unrevoked project API key (x-api-key). Not a user login.",
  demo: "A live demo session cookie. Sees only the demo project.",
  signed_in: "Any signed-in, unexpired user (site owner or tester).",
  site_owner: "The single site owner. Testers get 403.",
  project_viewer: "Member of this project with role viewer or above. Others get 404.",
  project_member: "Member of this project with role member or above. Viewers get 403.",
  project_owner: "Owner of this project. Members and viewers get 403.",
};

export const ROUTE_POLICY: readonly RoutePolicy[] = [
  { method: "GET", path: "/health", access: "public", why: "Liveness check for the host" },
  { method: "GET", path: "/ready", access: "public", why: "Readiness check (database and Redis)" },
  {
    method: "POST",
    path: "/v1/ingest",
    access: "api_key",
    why: "SDK sends events",
    noAudit: "High volume; counted per day in usage counters",
  },
  {
    method: "POST",
    path: "/v1/auth/signup",
    access: "public",
    why: "Needs a valid invite code",
    audit: ["auth.signup", "auth.signup_refused"],
  },
  {
    method: "POST",
    path: "/v1/auth/login",
    access: "public",
    why: "Rate limited per email and IP",
    audit: ["auth.login", "auth.login_failed", "auth.login_expired"],
  },
  {
    method: "POST",
    path: "/v1/auth/refresh",
    access: "public",
    why: "Needs the refresh cookie",
    audit: ["auth.refresh_reuse_detected"],
  },
  {
    method: "POST",
    path: "/v1/auth/logout",
    access: "public",
    why: "Ends the cookie's session",
    audit: ["auth.logout"],
  },
  { method: "GET", path: "/v1/me", access: "signed_in", why: "Own account" },
  { method: "GET", path: "/v1/me/ai", access: "signed_in", why: "Own AI access state" },
  {
    method: "POST",
    path: "/v1/me/ai-consent",
    access: "signed_in",
    why: "Own consent",
    audit: ["ai.consent_given"],
  },
  {
    method: "DELETE",
    path: "/v1/me/ai-consent",
    access: "signed_in",
    why: "Withdraw own consent",
    audit: ["ai.consent_withdrawn"],
  },
  { method: "GET", path: "/v1/projects", access: "signed_in", why: "Lists only own projects" },
  {
    method: "POST",
    path: "/v1/projects",
    access: "signed_in",
    why: "Creates a project the caller owns",
    audit: ["project.created"],
  },
  { method: "GET", path: "/v1/projects/:id", access: "project_viewer", why: "Project details" },
  {
    method: "GET",
    path: "/v1/projects/:id/stats",
    access: "project_viewer",
    why: "Dashboard numbers",
  },
  {
    method: "PATCH",
    path: "/v1/projects/:id",
    access: "project_owner",
    why: "Rename or change settings",
    audit: ["project.renamed"],
  },
  {
    method: "DELETE",
    path: "/v1/projects/:id",
    access: "project_owner",
    why: "Deletes all its data",
    audit: ["project.deleted"],
  },
  {
    method: "GET",
    path: "/v1/projects/:id/keys",
    access: "project_owner",
    why: "Key prefixes only",
  },
  {
    method: "POST",
    path: "/v1/projects/:id/keys",
    access: "project_owner",
    why: "Key shown once",
    audit: ["api_key.created"],
  },
  {
    method: "DELETE",
    path: "/v1/projects/:id/keys/:keyId",
    access: "project_owner",
    why: "Revoke a key",
    audit: ["api_key.revoked"],
  },
  { method: "GET", path: "/v1/projects/:id/issues", access: "project_viewer", why: "Issue list" },
  {
    method: "GET",
    path: "/v1/projects/:id/issues/:issueId",
    access: "project_viewer",
    why: "Issue detail",
  },
  {
    method: "GET",
    path: "/v1/projects/:id/issues/:issueId/similar",
    access: "project_viewer",
    why: "Similar issues in the same project only",
  },
  {
    method: "GET",
    path: "/v1/projects/:id/issues/:issueId/explain",
    access: "project_viewer",
    why: "Stored explanation; never calls the AI",
  },
  {
    method: "POST",
    path: "/v1/projects/:id/issues/:issueId/explain",
    access: "project_member",
    why: "May call the AI; also needs the AI gates and limits",
    audit: ["ai.explanation_generated"],
  },
  {
    method: "PATCH",
    path: "/v1/projects/:id/issues/:issueId",
    access: "project_member",
    why: "Resolve, ignore, reopen",
    audit: ["issue.resolved", "issue.ignored", "issue.reopened", "issue.note_added"],
  },
  {
    method: "POST",
    path: "/v1/projects/:id/issues/:issueId/notes",
    access: "project_member",
    why: "Add a note",
    audit: ["issue.note_added"],
  },
  { method: "GET", path: "/v1/admin/invites", access: "site_owner", why: "Invite list" },
  {
    method: "POST",
    path: "/v1/admin/invites",
    access: "site_owner",
    why: "Code shown once",
    audit: ["invite.created"],
  },
  {
    method: "DELETE",
    path: "/v1/admin/invites/:inviteId",
    access: "site_owner",
    why: "Cancel an invite",
    audit: ["invite.cancelled"],
  },
  { method: "GET", path: "/v1/admin/testers", access: "site_owner", why: "Tester list" },
  {
    method: "PATCH",
    path: "/v1/admin/testers/:userId",
    access: "site_owner",
    why: "AI permission or expiry for a tester",
    audit: ["tester.ai_allowed", "tester.ai_removed"],
  },
  {
    method: "DELETE",
    path: "/v1/admin/testers/:userId",
    access: "site_owner",
    why: "Delete a tester and their data",
    audit: ["tester.deleted"],
  },
  { method: "GET", path: "/v1/admin/usage", access: "site_owner", why: "Usage and testers" },
  { method: "GET", path: "/v1/admin/queue", access: "site_owner", why: "Queue health" },
  { method: "GET", path: "/v1/admin/switches", access: "site_owner", why: "Kill switches" },
  {
    method: "PATCH",
    path: "/v1/admin/switches",
    access: "site_owner",
    why: "Turn features on or off",
    audit: ["switch.turned_on", "switch.turned_off"],
  },
  {
    method: "POST",
    path: "/v1/demo/session",
    access: "public",
    why: "Starts a demo; sessions per IP limited",
    noAudit: "Anonymous; limited per IP and kept in demo_sessions",
  },
  { method: "GET", path: "/v1/demo/session", access: "demo", why: "Own demo session" },
  {
    method: "DELETE",
    path: "/v1/demo/session",
    access: "demo",
    why: "End own demo session",
    noAudit: "Ends the visitor's own demo session only",
  },
  { method: "GET", path: "/v1/demo/scenarios", access: "demo", why: "Scenario list" },
  { method: "GET", path: "/v1/demo/stats", access: "demo", why: "Demo dashboard numbers" },
  { method: "GET", path: "/v1/demo/issues", access: "demo", why: "Demo issues only" },
  { method: "GET", path: "/v1/demo/issues/:issueId", access: "demo", why: "Demo issue detail" },
  {
    method: "GET",
    path: "/v1/demo/issues/:issueId/similar",
    access: "demo",
    why: "Stored vectors; no AI call",
  },
  {
    method: "GET",
    path: "/v1/demo/issues/:issueId/explain",
    access: "demo",
    why: "Pre-generated answer; no AI call",
  },
  {
    method: "PATCH",
    path: "/v1/demo/issues/:issueId",
    access: "demo",
    why: "Limited actions per session",
    audit: ["issue.resolved", "issue.ignored", "issue.reopened", "issue.note_added"],
  },
  {
    method: "POST",
    path: "/v1/demo/issues/:issueId/notes",
    access: "demo",
    why: "Limited notes per session",
    audit: ["issue.note_added"],
  },
  {
    method: "POST",
    path: "/v1/demo/scenarios/:id/trigger",
    access: "demo",
    why: "Limited triggers per session and per day",
    noAudit: "Sends made-up sample events; limited per session and per day",
  },
];

export const ROUTE_TABLE_START = "<!-- route-table:start -->";
export const ROUTE_TABLE_END = "<!-- route-table:end -->";

function auditCell(route: RoutePolicy): string {
  if (route.audit) return route.audit.map((action) => `\`${action}\``).join(", ");
  if (route.noAudit) return `none: ${route.noAudit}`;
  return "read only";
}

export function renderRouteTable(routes: readonly RoutePolicy[] = ROUTE_POLICY): string {
  return [
    ROUTE_TABLE_START,
    "",
    "| Access | Who passes |",
    "|---|---|",
    ...ACCESS_LEVELS.map((access) => `| \`${access}\` | ${ACCESS_MEANING[access]} |`),
    "",
    "| Method | Path | Access | Why | Audit log |",
    "|---|---|---|---|---|",
    ...routes.map(
      (route) =>
        `| ${route.method} | \`${route.path}\` | \`${route.access}\` | ${route.why} | ${auditCell(route)} |`,
    ),
    "",
    ROUTE_TABLE_END,
  ].join("\n");
}

export function replaceRouteTable(document: string, table = renderRouteTable()): string {
  const start = document.indexOf(ROUTE_TABLE_START);
  const end = document.indexOf(ROUTE_TABLE_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error("The document has no route table markers");
  }
  return document.slice(0, start) + table + document.slice(end + ROUTE_TABLE_END.length);
}

export function sameTable(a: string, b: string): boolean {
  const squash = (text: string) =>
    text
      .replace(/-{3,}/g, "---")
      .replace(/[ \t]*\|[ \t]*/g, "|")
      .replace(/[ \t]+/g, " ");
  return squash(a) === squash(b);
}
