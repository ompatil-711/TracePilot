import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssuePage, ProjectStats } from "../lib/endpoints";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

const ISSUE_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date().toISOString();

const STATS: ProjectStats = {
  generatedAt: NOW,
  daily: [
    { error: 1, warning: 0, info: 0 },
    { error: 0, warning: 0, info: 0 },
    { error: 2, warning: 1, info: 0 },
    { error: 0, warning: 0, info: 0 },
    { error: 0, warning: 0, info: 1 },
    { error: 3, warning: 0, info: 0 },
    { error: 4, warning: 2, info: 0 },
  ],
  totals: {
    openIssues: 14,
    resolvedIssues: 3,
    ignoredIssues: 1,
    newIssues7d: 7,
    events24h: 6,
    events7d: 14,
  },
  releases: [
    { release: "1.4.2", events: 152, lastSeen: NOW },
    { release: "1.4.1", events: 24, lastSeen: NOW },
  ],
};

const NOISIEST: IssuePage = {
  nextCursor: null,
  issues: [
    {
      id: ISSUE_ID,
      title: "TypeError: Cannot read properties of undefined (reading 'percent')",
      type: "TypeError",
      culprit: "applyCoupon",
      level: "error",
      status: "open",
      eventCount: 40,
      firstSeen: NOW,
      lastSeen: NOW,
      resolvedAt: null,
      reopenedCount: 0,
      trend: [],
    },
  ],
};

type Answer = (path: string) => Response;

function serve(answer: Answer) {
  const fetcher = vi.fn((path: string) =>
    Promise.resolve(
      path === "/health" || path === "/ready" ? Response.json({ status: "ok" }) : answer(path),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

const sessionOk = () => Response.json({ projectId: "p", expiresAt: NOW, triggersLeft: 10 });
const noSession = () =>
  Response.json({ error: { code: "DEMO_SESSION_REQUIRED", message: "x" } }, { status: 401 });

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
  window.localStorage.clear();
});

describe("DemoOverviewPage", () => {
  it("shows totals, the 7-day chart data, the noisiest issues and releases", async () => {
    const fetcher = serve((path) => {
      if (path === "/v1/demo/session") return sessionOk();
      if (path === "/v1/demo/stats") return Response.json(STATS);
      if (path.startsWith("/v1/demo/issues")) return Response.json(NOISIEST);
      return Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 });
    });
    renderAt("/demo/overview");

    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(await screen.findByText("3 resolved · 1 ignored")).toBeInTheDocument();
    expect(screen.getByText("Open issues").nextElementSibling).toHaveTextContent("14");

    const table = screen.getByRole("table", { name: /events per day/i });
    const today = within(table).getByRole("row", { name: /today/i });
    expect(today).toHaveTextContent("Today420");

    const noisy = await screen.findByRole("link", { name: /reading 'percent'/ });
    expect(noisy).toHaveAttribute("href", `/demo/issues/${ISSUE_ID}`);
    expect(noisy).toHaveTextContent("40");

    expect(screen.getByRole("rowheader", { name: "1.4.2" })).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(
      "/v1/demo/issues?status=open&sort=events&limit=5",
      expect.anything(),
    );
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  });

  it("offers to start the demo when there is no session", async () => {
    let started = false;
    serve((path) => {
      if (path === "/v1/demo/session") {
        if (!started) {
          started = true;
          return noSession();
        }
        return sessionOk();
      }
      if (path === "/v1/demo/stats") return Response.json(STATS);
      return Response.json(NOISIEST);
    });
    const user = userEvent.setup();
    renderAt("/demo/overview");

    await user.click(await screen.findByRole("button", { name: "Start the demo" }));
    expect(await screen.findByText("3 resolved · 1 ignored")).toBeInTheDocument();
  });

  it("shows an empty chart message and a retry on errors", async () => {
    let failStats = true;
    serve((path) => {
      if (path === "/v1/demo/session") return sessionOk();
      if (path === "/v1/demo/stats") {
        if (failStats) {
          failStats = false;
          return Response.json({ error: { code: "BAD", message: "Boom" } }, { status: 400 });
        }
        return Response.json({
          ...STATS,
          daily: STATS.daily.map(() => ({ error: 0, warning: 0, info: 0 })),
          releases: [],
        });
      }
      return Response.json({ issues: [], nextCursor: null });
    });
    const user = userEvent.setup();
    renderAt("/demo/overview");

    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No events in the last 7 days.")).toBeInTheDocument();
    expect(screen.getByText("No open issues. Nice.")).toBeInTheDocument();
    expect(screen.getByText("No releases reported yet.")).toBeInTheDocument();
  });

  it("shows a tip that stays hidden once dismissed", async () => {
    serve((path) => {
      if (path === "/v1/demo/session") return sessionOk();
      if (path === "/v1/demo/stats") return Response.json(STATS);
      return Response.json(NOISIEST);
    });
    const user = userEvent.setup();
    renderAt("/demo/overview");

    const tip = await screen.findByRole("complementary", { name: "Tip" });
    expect(tip).toHaveTextContent(/breaks on purpose/);
    await user.click(within(tip).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("complementary", { name: "Tip" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("tracepilot.hidden-hints")).toBe('["overview"]');
  });

  it("offers a new session when the session ends while browsing", async () => {
    let expired = false;
    serve((path) => {
      if (path === "/v1/demo/session") return expired ? noSession() : sessionOk();
      if (path === "/v1/demo/stats") return Response.json(STATS);
      return noSession();
    });
    const user = userEvent.setup();
    renderAt("/demo/overview");

    const noisy = await screen.findByRole("region", { name: "Noisiest open issues" });
    expect(await within(noisy).findByRole("alert")).toHaveTextContent(/session has ended/i);
    expired = true;
    await user.click(within(noisy).getByRole("button", { name: "Start a new session" }));
    expect(await screen.findByRole("button", { name: "Start the demo" })).toBeInTheDocument();
  });
});
