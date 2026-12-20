import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../lib/api";
import type {
  AiAccess,
  ApiKeyView,
  ExplainState,
  ExplanationView,
  IssueDetail,
  IssuePage,
  Me,
  Project,
  ProjectStats,
  SimilarResult,
} from "../lib/endpoints";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date().toISOString();

function project(role: Project["role"] = "owner"): Project {
  return {
    id: PROJECT_ID,
    name: "Shop API",
    slug: "shop-api-abc123",
    kind: "owner",
    retentionDays: 30,
    createdAt: NOW,
    role,
  };
}

function me(role: Project["role"] = "owner"): Me {
  return {
    user: { id: "u1", email: "dev@example.com", role: "owner", aiAllowed: false, expiresAt: null },
    ai: { status: "available", allowed: true, consentAt: null },
    projects: [project(role)],
  };
}

const STATS: ProjectStats = {
  generatedAt: NOW,
  daily: Array.from({ length: 7 }, () => ({ error: 0, warning: 0, info: 0 })),
  totals: {
    openIssues: 0,
    resolvedIssues: 0,
    ignoredIssues: 0,
    newIssues7d: 0,
    events24h: 0,
    events7d: 0,
  },
  releases: [],
};

const EMPTY: IssuePage = { issues: [], nextCursor: null };

const FIRST: IssuePage = {
  nextCursor: null,
  issues: [
    {
      id: "66666666-6666-4666-8666-666666666666",
      title: "Error: TracePilot test: it works",
      type: "Error",
      culprit: null,
      level: "error",
      status: "open",
      eventCount: 1,
      firstSeen: NOW,
      lastSeen: NOW,
      resolvedAt: null,
      reopenedCount: 0,
      trend: [],
    },
  ],
};

const KEY: ApiKeyView = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "production",
  prefix: "tp_live_abcdef",
  lastUsedAt: null,
  revokedAt: null,
  createdAt: NOW,
};

interface Call {
  method: string;
  path: string;
  body: unknown;
  auth: string | null;
}

type Handler = (call: Call) => Response | undefined;

function serve(handler: Handler) {
  const calls: Call[] = [];
  const fetcher = vi.fn((path: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: Call = {
      method: init?.method ?? "GET",
      path,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      auth: headers.Authorization ?? null,
    };
    calls.push(call);
    if (path === "/health" || path === "/ready") {
      return Promise.resolve(Response.json({ status: "ok" }));
    }
    const answer = handler(call);
    return Promise.resolve(
      answer ??
        Response.json({ error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 }),
    );
  });
  vi.stubGlobal("fetch", fetcher);
  return calls;
}

const unauthorized = () =>
  Response.json({ error: { code: "UNAUTHORIZED", message: "Please log in" } }, { status: 401 });

const session = () =>
  Response.json({
    accessToken: "token-1",
    tokenType: "Bearer",
    expiresIn: 900,
    user: me().user,
  });

function loggedIn(role: Project["role"] = "owner", extra: Handler = () => undefined): Call[] {
  let keys: ApiKeyView[] = [KEY];
  return serve((call) => {
    const answer = extra(call);
    if (answer) return answer;
    const base = `/v1/projects/${PROJECT_ID}`;
    if (call.path === "/v1/auth/refresh") return session();
    if (call.path === "/v1/me") return Response.json(me(role));
    if (call.path === "/v1/projects" && call.method === "GET") {
      return Response.json({ projects: [project(role)] });
    }
    if (call.path === base && call.method === "GET")
      return Response.json({ project: project(role) });
    if (call.path === base && call.method === "DELETE") return new Response(null, { status: 204 });
    if (call.path === `${base}/stats`) return Response.json(STATS);
    if (call.path.startsWith(`${base}/issues`)) return Response.json(EMPTY);
    if (call.path === `${base}/keys` && call.method === "GET") return Response.json({ keys });
    if (call.path === `${base}/keys` && call.method === "POST") {
      const created = { ...KEY, id: "55555555-5555-4555-8555-555555555555", name: "staging" };
      keys = [created, ...keys];
      return Response.json({ key: "tp_live_SECRETVALUE", apiKey: created }, { status: 201 });
    }
    if (call.path === `${base}/keys/${KEY.id}` && call.method === "DELETE") {
      keys = keys.map((k) => (k.id === KEY.id ? { ...k, revokedAt: NOW } : k));
      return new Response(null, { status: 204 });
    }
    return undefined;
  });
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  setAccessToken(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("account pages", () => {
  it("sends a visitor without a session to the login page and keeps where they were going", async () => {
    serve((call) => (call.path === "/v1/auth/refresh" ? unauthorized() : undefined));
    const router = renderAt(`/app/projects/${PROJECT_ID}/issues`);
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe(
      `?next=${encodeURIComponent(`/app/projects/${PROJECT_ID}/issues`)}`,
    );
  });

  it("logs in, sends the token, and lands on the projects page", async () => {
    let signedIn = false;
    const calls = serve((call) => {
      if (call.path === "/v1/auth/refresh") return unauthorized();
      if (call.path === "/v1/auth/login") {
        signedIn = true;
        return session();
      }
      if (call.path === "/v1/me") return signedIn ? Response.json(me()) : unauthorized();
      if (call.path === "/v1/projects") return Response.json({ projects: [project()] });
      return undefined;
    });
    const user = userEvent.setup();
    const router = renderAt("/login?next=//evil.example");
    await user.click(await screen.findByRole("button", { name: "Log in" }));
    expect(screen.getByText("Enter your email.")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/v1/auth/login")).toBe(false);

    await user.type(screen.getByLabelText("Email"), "dev@example.com");
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("heading", { name: "Your projects" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/app");
    expect(await screen.findByRole("link", { name: "Shop API" })).toHaveAttribute(
      "href",
      `/app/projects/${PROJECT_ID}`,
    );
    expect(calls.find((c) => c.path === "/v1/auth/login")?.body).toEqual({
      email: "dev@example.com",
      password: "correct horse battery",
    });
    expect(calls.find((c) => c.path === "/v1/projects")?.auth).toBe("Bearer token-1");
  });

  it("shows and hides the password on request", async () => {
    serve((call) => (call.path === "/v1/auth/refresh" ? unauthorized() : undefined));
    const user = userEvent.setup();
    renderAt("/login");
    const password = await screen.findByLabelText("Password");
    await user.type(password, "my secret words");
    expect(password).toHaveAttribute("type", "password");

    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(password).toHaveAttribute("type", "text");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveTextContent("Hide");
    await user.click(toggle);
    expect(password).toHaveAttribute("type", "password");
  });

  it("tells the user why they were logged out after an idle hour", async () => {
    serve((call) => (call.path === "/v1/auth/refresh" ? unauthorized() : undefined));
    renderAt("/login?reason=idle");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "You were logged out after 1 hour without activity",
    );
  });

  it("keeps the login button off until the server is awake", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderAt("/login");
    expect(await screen.findByRole("button", { name: "Waiting for the server…" })).toBeDisabled();
  });

  it("shows the server's message for a wrong password", async () => {
    serve((call) => {
      if (call.path === "/v1/auth/refresh") return unauthorized();
      if (call.path === "/v1/auth/login") {
        return Response.json(
          { error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect" } },
          { status: 401 },
        );
      }
      return undefined;
    });
    const user = userEvent.setup();
    renderAt("/login");
    await screen.findByRole("button", { name: "Log in" });
    await user.type(screen.getByLabelText("Email"), "dev@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect");
  });

  it("checks the signup form before sending it", async () => {
    const calls = serve((call) => (call.path === "/v1/auth/refresh" ? unauthorized() : undefined));
    const user = userEvent.setup();
    renderAt("/signup");
    await screen.findByRole("button", { name: "Create account" });
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("Enter your invite code.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 10 characters.")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/v1/auth/signup")).toBe(false);
  });

  it("shows the project dashboard with an empty state that points to setup", async () => {
    loggedIn();
    renderAt(`/app/projects/${PROJECT_ID}/issues`);
    const nav = await screen.findByRole("navigation", { name: "Shop API" });
    expect(within(nav).getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(await screen.findByText(/no open issues/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Set up your app" })).toHaveAttribute(
      "href",
      `/app/projects/${PROJECT_ID}/setup`,
    );
    expect(screen.queryByRole("complementary", { name: "Tip" })).not.toBeInTheDocument();
  });

  it("walks an owner through setup and notices the first error", async () => {
    let issueCalls = 0;
    loggedIn("owner", (call) => {
      if (!call.path.startsWith(`/v1/projects/${PROJECT_ID}/issues`)) return undefined;
      issueCalls += 1;
      return Response.json(issueCalls < 2 ? EMPTY : FIRST);
    });
    const user = userEvent.setup();
    renderAt(`/app/projects/${PROJECT_ID}/setup`);
    expect(await screen.findByRole("heading", { name: "Set up your app" })).toBeInTheDocument();
    expect(await screen.findByRole("status")).toHaveTextContent(/waiting for your first error/i);
    expect(screen.getByText(/already has an active key/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create key" }));
    const reveal = await screen.findByRole("region", { name: "New API key" });
    expect(within(reveal).getByLabelText("API key")).toHaveValue("tp_live_SECRETVALUE");

    expect(
      await screen.findByText("First error received.", undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      `/app/projects/${PROJECT_ID}/issues/${FIRST.issues[0]?.id ?? ""}`,
    );
  }, 10_000);

  it("tells the owner when every key is revoked", async () => {
    loggedIn("owner", (call) =>
      call.path === `/v1/projects/${PROJECT_ID}/keys` && call.method === "GET"
        ? Response.json({ keys: [{ ...KEY, revokedAt: NOW }] })
        : undefined,
    );
    renderAt(`/app/projects/${PROJECT_ID}/setup`);
    expect(await screen.findByText(/all keys of this project are revoked/i)).toBeInTheDocument();
  });

  it("hides settings from a viewer", async () => {
    loggedIn("viewer");
    renderAt(`/app/projects/${PROJECT_ID}/settings`);
    const nav = await screen.findByRole("navigation", { name: "Shop API" });
    expect(within(nav).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "Set up" })).not.toBeInTheDocument();
    expect(await screen.findByText(/only project owners/i)).toBeInTheDocument();
  });

  it("creates a key, shows it once with a snippet, then hides it", async () => {
    const calls = loggedIn();
    const user = userEvent.setup();
    renderAt(`/app/projects/${PROJECT_ID}/settings`);
    await screen.findByRole("heading", { name: "Settings" });
    await screen.findByText("production");

    await user.type(screen.getByLabelText("Key name"), "staging");
    await user.click(screen.getByRole("button", { name: "Create key" }));

    const reveal = await screen.findByRole("region", { name: "New API key" });
    expect(within(reveal).getByLabelText("API key")).toHaveValue("tp_live_SECRETVALUE");
    const code = reveal.querySelector("pre")?.textContent ?? "";
    expect(code).toContain("process.env.TRACEPILOT_KEY");
    expect(code).not.toContain("tp_live_SECRETVALUE");
    expect(calls.find((c) => c.method === "POST" && c.path.endsWith("/keys"))?.body).toEqual({
      name: "staging",
    });

    await user.click(within(reveal).getByRole("button", { name: "I have saved the key" }));
    expect(screen.queryByDisplayValue("tp_live_SECRETVALUE")).not.toBeInTheDocument();
    expect(await screen.findByText("staging")).toBeInTheDocument();
  });

  it("shows no live AI block on an owner project", async () => {
    loggedIn();
    renderAt(`/app/projects/${PROJECT_ID}/settings`);
    await screen.findByText("production");
    expect(screen.queryByRole("heading", { name: "Live AI" })).not.toBeInTheDocument();
  });

  it("lets a tester turn live AI on only after every point is ticked, and off again", async () => {
    let ai: AiAccess = { status: "needs_consent", allowed: true, consentAt: null };
    const calls = loggedIn("owner", (call) => {
      if (call.path === `/v1/projects/${PROJECT_ID}` && call.method === "GET") {
        return Response.json({ project: { ...project(), kind: "tester" } });
      }
      if (call.path === "/v1/me/ai") return Response.json({ ai });
      if (call.path === "/v1/me/ai-consent" && call.method === "POST") {
        ai = { status: "available", allowed: true, consentAt: NOW };
        return Response.json({ ai });
      }
      if (call.path === "/v1/me/ai-consent" && call.method === "DELETE") {
        ai = { status: "needs_consent", allowed: true, consentAt: null };
        return Response.json({ ai });
      }
      return undefined;
    });
    const user = userEvent.setup();
    renderAt(`/app/projects/${PROJECT_ID}/settings`);

    const turnOn = await screen.findByRole("button", { name: "Turn on live AI" });
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(4);
    for (const box of boxes.slice(0, 3)) await user.click(box);
    expect(turnOn).toBeDisabled();
    await user.click(boxes[3] as HTMLElement);
    expect(turnOn).toBeEnabled();
    await user.click(turnOn);

    expect(await screen.findByText(/live AI is on for your account/i)).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/v1/me/ai-consent")?.body).toEqual({
      adult: true,
      outsideRestrictedRegions: true,
      testDataOnly: true,
      googleMayUseData: true,
    });

    await user.click(screen.getByRole("button", { name: "Turn off live AI" }));
    expect(await screen.findByRole("button", { name: "Turn on live AI" })).toBeDisabled();
  });

  it("tells a tester without permission that live AI is not available", async () => {
    loggedIn("owner", (call) => {
      if (call.path === `/v1/projects/${PROJECT_ID}` && call.method === "GET") {
        return Response.json({ project: { ...project(), kind: "tester" } });
      }
      if (call.path === "/v1/me/ai") {
        return Response.json({ ai: { status: "not_allowed", allowed: false, consentAt: null } });
      }
      return undefined;
    });
    renderAt(`/app/projects/${PROJECT_ID}/settings`);
    expect(await screen.findByText(/not available for this account/i)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("asks before revoking a key", async () => {
    const calls = loggedIn();
    const user = userEvent.setup();
    renderAt(`/app/projects/${PROJECT_ID}/settings`);
    await screen.findByText("production");

    await user.click(screen.getByRole("button", { name: "Revoke" }));
    const confirm = screen.getByRole("group", { name: "Revoke production" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Revoke" }));
    await user.click(screen.getByRole("button", { name: "Yes, revoke it" }));
    expect(await screen.findByText("revoked")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE" && c.path.endsWith(`/keys/${KEY.id}`))).toBe(
      true,
    );
  });

  it("deletes a project only after its name is typed", async () => {
    const calls = loggedIn();
    const user = userEvent.setup();
    const router = renderAt(`/app/projects/${PROJECT_ID}/settings`);
    await screen.findByRole("heading", { name: "Settings" });

    const remove = screen.getByRole("button", { name: "Delete project" });
    expect(remove).toBeDisabled();
    await user.type(screen.getByLabelText(/to confirm/i), "shop api");
    expect(remove).toBeDisabled();
    await user.clear(screen.getByLabelText(/to confirm/i));
    await user.type(screen.getByLabelText(/to confirm/i), "Shop API");
    await user.click(remove);

    await screen.findByRole("heading", { name: "Your projects" });
    expect(router.state.location.pathname).toBe("/app");
    expect(
      calls.some((c) => c.method === "DELETE" && c.path === `/v1/projects/${PROJECT_ID}`),
    ).toBe(true);
  });

  it("points the header Dashboard link to the user's projects after login", async () => {
    loggedIn();
    renderAt("/app");
    await screen.findByRole("heading", { name: "Your projects" });
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/app");
    expect(within(main).queryByRole("link", { name: "Log in" })).not.toBeInTheDocument();
    expect(localStorage.getItem("tracepilot.signed-in")).toBe("1");
  });

  it("logs out and clears the session", async () => {
    const calls = loggedIn("owner", (call) =>
      call.path === "/v1/auth/logout" ? new Response(null, { status: 204 }) : undefined,
    );
    const user = userEvent.setup();
    const router = renderAt("/app");
    await screen.findByText("dev@example.com");
    await user.click(screen.getByRole("button", { name: "Log out" }));
    await screen.findByRole("heading", { name: "Log in" });
    expect(router.state.location.pathname).toBe("/login");
    expect(calls.some((c) => c.path === "/v1/auth/logout")).toBe(true);
    expect(localStorage.getItem("tracepilot.signed-in")).toBeNull();
    expect(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", {
        name: "Dashboard",
      }),
    ).toHaveAttribute("href", "/demo/overview");
  });
});

describe("similar issues panel", () => {
  const issue = FIRST.issues[0]!;
  const detail: IssueDetail = {
    issue,
    timeline: [],
    releases: [],
    notes: [],
    latestEvent: null,
    recentEvents: [],
  };
  const twinId = "77777777-7777-4777-8777-777777777777";
  const issueBase = `/v1/projects/${PROJECT_ID}/issues/${issue.id}`;

  function withSimilar(result: SimilarResult) {
    return loggedIn("viewer", (call) => {
      if (call.path === `${issueBase}/similar`) return Response.json(result);
      if (call.path === `${issueBase}/explain`) {
        return Response.json({ availability: "off", explanation: null, stale: false });
      }
      if (call.path === issueBase) return Response.json(detail);
      return undefined;
    });
  }

  it("lists close matches with how they were fixed, linking to each issue", async () => {
    const calls = withSimilar({
      embedded: true,
      minSimilarity: 0.85,
      similar: [
        {
          id: twinId,
          title: "TypeError: cart total is NaN",
          type: "TypeError",
          culprit: null,
          level: "error",
          status: "resolved",
          lastSeen: NOW,
          eventCount: 3,
          similarity: 0.968,
          resolution: "Guard against an empty cart.",
        },
      ],
    });
    renderAt(`/app/projects/${PROJECT_ID}/issues/${issue.id}`);
    const panel = await screen.findByRole("region", { name: "Similar issues" });
    expect(await within(panel).findByText("96% match")).toBeInTheDocument();
    expect(within(panel).getByText("Guard against an empty cart.")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /cart total is NaN/ })).toHaveAttribute(
      "href",
      `/app/projects/${PROJECT_ID}/issues/${twinId}`,
    );
    expect(calls.find((c) => c.path === `${issueBase}/similar`)?.auth).toBe("Bearer token-1");
  });

  it("explains an empty panel when the issue has not been read by AI", async () => {
    withSimilar({ embedded: false, minSimilarity: 0.85, similar: [] });
    renderAt(`/app/projects/${PROJECT_ID}/issues/${issue.id}`);
    const panel = await screen.findByRole("region", { name: "Similar issues" });
    expect(
      await within(panel).findByText(/once TracePilot.s AI has read this issue/),
    ).toBeInTheDocument();
  });

  it("says when nothing close was found", async () => {
    withSimilar({ embedded: true, minSimilarity: 0.85, similar: [] });
    renderAt(`/app/projects/${PROJECT_ID}/issues/${issue.id}`);
    const panel = await screen.findByRole("region", { name: "Similar issues" });
    expect(await within(panel).findByText(/no close match/i)).toBeInTheDocument();
  });
});

describe("AI explanation panel", () => {
  const issue = FIRST.issues[0]!;
  const detail: IssueDetail = {
    issue,
    timeline: [],
    releases: [],
    notes: [],
    latestEvent: null,
    recentEvents: [],
  };
  const twinId = "77777777-7777-4777-8777-777777777777";
  const issueBase = `/v1/projects/${PROJECT_ID}/issues/${issue.id}`;
  const page = `/app/projects/${PROJECT_ID}/issues/${issue.id}`;
  const saved: ExplanationView = {
    id: "88888888-8888-4888-8888-888888888888",
    model: "gemini-3.5-flash",
    promptVersion: "explain-v1",
    pregenerated: false,
    createdAt: NOW,
    explanation: {
      basis: "past_issues",
      summary: "The test error was thrown on purpose.",
      likelyCause: "The setup page sent a test event.",
      suggestedFixes: ["Nothing to fix; resolve the issue."],
      confidence: "high",
      citations: [{ issueId: twinId, title: "Error: older test", why: "Same test error." }],
    },
  };

  function withExplain(
    role: Project["role"],
    initial: ExplainState,
    post: () => Response = () =>
      Response.json({ explanation: saved, cached: false, droppedCitations: 0 }),
  ) {
    return loggedIn(role, (call) => {
      if (call.path === `${issueBase}/explain`) {
        return call.method === "POST" ? post() : Response.json(initial);
      }
      if (call.path === `${issueBase}/similar`) {
        return Response.json({ embedded: false, minSimilarity: 0.85, similar: [] });
      }
      if (call.path === issueBase) return Response.json(detail);
      return undefined;
    });
  }

  it("asks the AI on click and shows the answer with its sources", async () => {
    const calls = withExplain("owner", {
      availability: "available",
      explanation: null,
      stale: false,
    });
    const user = userEvent.setup();
    renderAt(page);
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    await user.click(await within(panel).findByRole("button", { name: "Explain with AI" }));

    expect(await within(panel).findByText(saved.explanation.summary)).toBeInTheDocument();
    expect(within(panel).getByText("high confidence")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Error: older test" })).toHaveAttribute(
      "href",
      `/app/projects/${PROJECT_ID}/issues/${twinId}`,
    );
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
    expect(
      calls.filter((c) => c.method === "POST" && c.path === `${issueBase}/explain`),
    ).toHaveLength(1);
  });

  it("shows a saved answer to a viewer, marks it outdated, and offers no button", async () => {
    withExplain("viewer", { availability: "available", explanation: saved, stale: true });
    renderAt(page);
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    expect(await within(panel).findByText(saved.explanation.summary)).toBeInTheDocument();
    expect(within(panel).getByText(/changed after this answer/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows AI text as plain text, never as HTML or links", async () => {
    const hostile: ExplanationView = {
      ...saved,
      explanation: {
        basis: "generic",
        summary: "<img src=x onerror=alert(1)> Nothing is wrong.",
        likelyCause: "<script>alert(1)</script>",
        suggestedFixes: ["[click me](javascript:alert(1))"],
        confidence: "low",
        citations: [],
      },
    };
    withExplain("viewer", { availability: "available", explanation: hostile, stale: false });
    renderAt(page);
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    expect(await within(panel).findByText(hostile.explanation.summary)).toBeInTheDocument();
    expect(within(panel).getByText("[click me](javascript:alert(1))")).toBeInTheDocument();
    expect(panel.querySelector("img, script")).toBeNull();
    expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
    expect(within(panel).getByText(/these are generic checks/)).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Generic checks" })).toBeInTheDocument();
  });

  it("keeps the issue page working when AI is off on the server", async () => {
    withExplain("owner", { availability: "off", explanation: null, stale: false });
    renderAt(page);
    expect(await screen.findByRole("heading", { name: issue.title })).toBeInTheDocument();
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    expect(await within(panel).findByText("AI is turned off on this server.")).toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /notes/i })).toBeInTheDocument();
  });

  it("explains why AI cannot be used", async () => {
    withExplain("owner", { availability: "needs_consent", explanation: null, stale: false });
    renderAt(page);
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    expect(await within(panel).findByText(/needs your consent/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the server's message when the daily limit is used up", async () => {
    withExplain("owner", { availability: "available", explanation: null, stale: false }, () =>
      Response.json(
        {
          error: { code: "AI_LIMIT", message: "Today's AI limit is used up. Try again tomorrow." },
        },
        { status: 429 },
      ),
    );
    const user = userEvent.setup();
    renderAt(page);
    const panel = await screen.findByRole("region", { name: "AI explanation" });
    await user.click(await within(panel).findByRole("button", { name: "Explain with AI" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent(/limit/i);
  });
});
