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

function serve(answer: (path: string) => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) =>
      Promise.resolve(
        path === "/health" || path === "/ready" ? Response.json({ status: "ok" }) : answer(path),
      ),
    ),
  );
}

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
    serve((path) =>
      path === `/v1/demo/issues/${ISSUE_ID}`
        ? Response.json(DETAIL)
        : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }),
    );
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
  });

  it("explains a missing issue", async () => {
    serve(() => Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }));
    renderAt(`/demo/issues/${ISSUE_ID}`);
    expect(await screen.findByRole("heading", { name: "Issue not found" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/nightly demo reset/i);
  });

  it("sends visitors without a session back to start the demo", async () => {
    serve(() =>
      Response.json({ error: { code: "DEMO_SESSION_REQUIRED", message: "x" } }, { status: 401 }),
    );
    renderAt(`/demo/issues/${ISSUE_ID}`);
    expect(await screen.findByRole("link", { name: "Start the demo" })).toHaveAttribute(
      "href",
      "/demo",
    );
  });
});
