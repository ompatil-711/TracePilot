import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueDetail } from "../lib/endpoints";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

const ISSUE_ID = "11111111-1111-4111-8111-111111111111";

const DETAIL: IssueDetail = {
  issue: {
    id: ISSUE_ID,
    title: "LoginError: Login failed for [REDACTED] with password=[REDACTED]",
    type: "LoginError",
    culprit: "login (demo/sample-shop.js)",
    level: "error",
    status: "open",
    eventCount: 12,
    firstSeen: "2026-12-05T10:00:00.000Z",
    lastSeen: new Date().toISOString(),
    resolvedAt: null,
    reopenedCount: 1,
  },
  latestEvent: {
    id: "e1",
    eventId: "ev-1",
    occurredAt: "2026-12-08T09:27:40.696Z",
    level: "error",
    message: "Login failed for [REDACTED] with password=[REDACTED]",
    stack: [
      {
        file: "/opt/render/project/src/apps/api/dist/demo/sample-shop.js",
        line: 27,
        column: 11,
        function: "login",
        inApp: true,
      },
      {
        file: "/opt/render/project/src/apps/api/dist/demo/scenarios.js",
        line: 30,
        column: 9,
        function: "leakPassword",
        inApp: true,
      },
      {
        file: "node:internal/process/task_queues",
        line: 103,
        column: 5,
        function: "process.processTicksAndRejections",
        inApp: false,
      },
    ],
    context: { route: "POST /login", body: { email: "[REDACTED]", password: "[REDACTED]" } },
    tags: { user: "a14a714c81943f9c" },
    service: "sample-shop",
    environment: "demo",
    release: "1.4.2",
  },
  recentEvents: [
    {
      id: "e1",
      occurredAt: "2026-12-08T09:27:40.696Z",
      message: "Login failed for [REDACTED] with password=[REDACTED]",
      release: "1.4.2",
    },
    {
      id: "e2",
      occurredAt: "2026-12-08T09:20:00.000Z",
      message: "Login failed for [REDACTED] with password=[REDACTED]",
      release: "1.4.2",
    },
  ],
};

const FULL: IssueDetail = {
  ...DETAIL,
  timeline: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 4, 6],
  releases: ["1.4.2"],
  notes: [
    {
      id: "n1",
      kind: "resolution",
      body: "Stopped logging the password field.",
      author: "member",
      mine: false,
      createdAt: "2026-12-06T10:00:00.000Z",
    },
  ],
};

interface Call {
  path: string;
  method: string;
  body: unknown;
}

type Answer = (call: Call) => Response | undefined;

function serve(answer: Answer) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init?: RequestInit) => {
      const call: Call = {
        path,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      if (path === "/health" || path === "/ready") {
        return Promise.resolve(Response.json({ status: "ok" }));
      }
      const custom = answer(call);
      if (custom) return Promise.resolve(custom);
      if (path === "/v1/demo/session") {
        return Promise.resolve(
          Response.json({ projectId: "p", expiresAt: "2026-12-08T12:00:00.000Z" }),
        );
      }
      return Promise.resolve(
        Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }),
      );
    }),
  );
  return calls;
}

const ISSUE_PATH = `/v1/demo/issues/${ISSUE_ID}`;

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DemoIssuePage", () => {
  it("shows the issue, its stack and what was redacted", async () => {
    serve(({ path }) => (path === ISSUE_PATH ? Response.json(DETAIL) : undefined));
    const user = userEvent.setup();
    renderAt(`/demo/issues/${ISSUE_ID}`);

    const title = await screen.findByRole("heading", { level: 1 });
    expect(title).toHaveTextContent(
      "LoginError: Login failed for [REDACTED] with password=[REDACTED]",
    );
    expect(screen.getByText(/removed 4 secrets/i)).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("1×")).toBeInTheDocument();

    const stack = screen.getByRole("list", { name: /stack frames/i });
    expect(within(stack).getByText("crashed here").closest("li")).toHaveTextContent("login");
    expect(within(stack).getByText("demo/sample-shop.js:27:11")).toBeInTheDocument();
    expect(within(stack).queryByText(/processTicksAndRejections/)).not.toBeInTheDocument();

    const toggle = within(stack).getByRole("button", { name: "Show 1 library frame" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(stack).getByText(/processTicksAndRejections/)).toBeInTheDocument();

    expect(screen.getByText("POST /login")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Tags" })).toHaveTextContent("user: a14a714c81943f9c");
    expect(screen.getByText(/latest 2 of 12 events/i)).toBeInTheDocument();
    expect(screen.queryByText("hunter2-demo")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← All issues" })).toHaveAttribute(
      "href",
      "/demo/issues",
    );
  });

  it("shows the saved AI answer and similar issues, with no way to call the AI", async () => {
    const calls = serve(({ path }) => {
      if (path === ISSUE_PATH) return Response.json(FULL);
      if (path === `${ISSUE_PATH}/explain`) {
        return Response.json({
          availability: "demo",
          stale: false,
          explanation: {
            id: "x1",
            model: "gemini-3.5-flash",
            promptVersion: "explain-v2",
            pregenerated: true,
            createdAt: "2026-12-19T10:00:00.000Z",
            explanation: {
              basis: "past_issues",
              summary: "The login error copies the request body into its message.",
              likelyCause: "The handler builds the message from the raw body.",
              suggestedFixes: ["Build the message without the body."],
              confidence: "medium",
              citations: [],
            },
          },
        });
      }
      if (path === `${ISSUE_PATH}/similar`) {
        return Response.json({
          embedded: true,
          minSimilarity: 0.85,
          similar: [
            {
              id: "22222222-2222-4222-8222-222222222222",
              title: "LoginError: session expired",
              type: "LoginError",
              culprit: null,
              level: "error",
              status: "resolved",
              lastSeen: new Date().toISOString(),
              eventCount: 3,
              similarity: 0.9,
              resolution: "Refreshed the session first.",
            },
          ],
        });
      }
      return undefined;
    });
    renderAt(`/demo/issues/${ISSUE_ID}`);

    const panel = await screen.findByRole("region", { name: "AI explanation" });
    expect(await within(panel).findByText("Pre-generated")).toBeInTheDocument();
    expect(within(panel).getByText(/visitors never trigger an AI call/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
    const similar = screen.getByRole("region", { name: "Similar issues" });
    expect(await within(similar).findByText("90% match")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST" && call.path.endsWith("/explain"))).toBe(
      false,
    );
  });

  it("shows the 14-day timeline and the notes", async () => {
    serve(({ path }) => (path === ISSUE_PATH ? Response.json(FULL) : undefined));
    renderAt(`/demo/issues/${ISSUE_ID}`);

    const chart = await screen.findByRole("figure", { name: "Events, last 14 days" });
    expect(chart).toHaveTextContent("12 in total");
    expect(within(chart).getByRole("row", { name: "Today 6" })).toBeInTheDocument();

    const notes = screen.getByRole("region", { name: /notes/i });
    expect(within(notes).getByText("Stopped logging the password field.")).toBeInTheDocument();
    expect(within(notes).getByText("resolution")).toBeInTheDocument();
    expect(within(notes).getByText("Team member")).toBeInTheDocument();
    expect(within(notes).getByText(/visible to every visitor/)).toBeInTheDocument();
  });

  it("resolves an issue with a note, then offers to reopen it", async () => {
    let status = "open";
    const calls = serve(({ path, method, body }) => {
      if (path !== ISSUE_PATH) return undefined;
      if (method === "PATCH") {
        status = (body as { status: string }).status;
        return Response.json({ issue: { ...FULL.issue, status } });
      }
      return Response.json({ ...FULL, issue: { ...FULL.issue, status } });
    });
    const user = userEvent.setup();
    renderAt(`/demo/issues/${ISSUE_ID}`);

    await user.click(await screen.findByRole("button", { name: "Resolve" }));
    const note = screen.getByLabelText(/how was it fixed/i);
    expect(note).toHaveFocus();
    await user.type(note, "  Masked the field  ");
    await user.click(screen.getByRole("button", { name: "Mark resolved" }));

    expect(await screen.findByText(/marked as resolved/i)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({
      status: "resolved",
      note: "Masked the field",
    });

    await user.click(screen.getByRole("button", { name: "Reopen" }));
    expect(await screen.findByRole("button", { name: "Ignore" })).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "PATCH").at(-1)?.body).toEqual({
      status: "open",
    });
  });

  it("shows the server's message when the action limit is hit", async () => {
    serve(({ path, method }) => {
      if (path !== ISSUE_PATH) return undefined;
      if (method === "PATCH") {
        return Response.json(
          { error: { code: "RATE_LIMITED", message: "Too many changes; wait a few minutes" } },
          { status: 429 },
        );
      }
      return Response.json(FULL);
    });
    const user = userEvent.setup();
    renderAt(`/demo/issues/${ISSUE_ID}`);

    await user.click(await screen.findByRole("button", { name: "Ignore" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many changes");
  });

  it("adds a note, and refuses an empty one", async () => {
    let notes = FULL.notes ?? [];
    const calls = serve(({ path, method, body }) => {
      if (path === `${ISSUE_PATH}/notes` && method === "POST") {
        const note = {
          id: "n2",
          kind: "comment" as const,
          body: (body as { body: string }).body,
          author: "demo" as const,
          mine: false,
          createdAt: new Date().toISOString(),
        };
        notes = [...notes, note];
        return Response.json({ note }, { status: 201 });
      }
      return path === ISSUE_PATH ? Response.json({ ...FULL, notes }) : undefined;
    });
    const user = userEvent.setup();
    renderAt(`/demo/issues/${ISSUE_ID}`);

    const add = await screen.findByRole("button", { name: "Add note" });
    await user.click(add);
    expect(screen.getByText("Write something first.")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST")).toBe(false);

    await user.type(screen.getByLabelText("Add a note"), "Checking the login form");
    await user.click(add);
    expect(await screen.findByText("Checking the login form")).toBeInTheDocument();
    expect(screen.getByLabelText("Add a note")).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Notes (2)" })).toBeInTheDocument();
  });

  it("explains a missing issue", async () => {
    serve(() => undefined);
    renderAt(`/demo/issues/${ISSUE_ID}`);
    expect(await screen.findByRole("heading", { name: "Issue not found" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/nightly demo reset/i);
  });

  it("offers to start the demo in place when there is no session", async () => {
    let started = false;
    serve(({ path, method }) => {
      if (path === "/v1/demo/session" && method === "POST") {
        started = true;
        return Response.json({ projectId: "p", expiresAt: "2026-12-08T12:00:00.000Z" });
      }
      if (path === "/v1/demo/session" && !started) {
        return Response.json(
          { error: { code: "DEMO_SESSION_REQUIRED", message: "x" } },
          { status: 401 },
        );
      }
      return path === ISSUE_PATH ? Response.json(DETAIL) : undefined;
    });
    const user = userEvent.setup();
    renderAt(`/demo/issues/${ISSUE_ID}`);

    await user.click(await screen.findByRole("button", { name: "Start the demo" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("LoginError");
  });
});
