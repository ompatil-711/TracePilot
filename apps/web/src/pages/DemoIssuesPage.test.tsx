import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssuePage, ListIssue, ProjectStats } from "../lib/endpoints";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

const NOW = new Date().toISOString();

class BadRequest extends Error {}

function issue(n: number, patch: Partial<ListIssue> = {}): ListIssue {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title: `Error number ${n}`,
    type: "Error",
    culprit: `step${n}`,
    level: "error",
    status: "open",
    eventCount: n * 10,
    firstSeen: NOW,
    lastSeen: NOW,
    resolvedAt: null,
    reopenedCount: 0,
    trend: [0, 1, 2],
    ...patch,
  };
}

const STATS: ProjectStats = {
  generatedAt: NOW,
  daily: Array.from({ length: 7 }, () => ({ error: 0, warning: 0, info: 0 })),
  totals: {
    openIssues: 3,
    resolvedIssues: 0,
    ignoredIssues: 0,
    newIssues7d: 3,
    events24h: 0,
    events7d: 0,
  },
  releases: [
    { release: "1.4.2", events: 10, lastSeen: NOW },
    { release: "1.4.1", events: 5, lastSeen: NOW },
  ],
};

function serve(issues: (params: URLSearchParams) => IssuePage) {
  const fetcher = vi.fn((path: string) => {
    const url = new URL(path, "http://test");
    let response: Response;
    if (path === "/health" || path === "/ready") response = Response.json({ status: "ok" });
    else if (url.pathname === "/v1/demo/session")
      response = Response.json({ projectId: "p", expiresAt: NOW, triggersLeft: 10 });
    else if (url.pathname === "/v1/demo/stats") response = Response.json(STATS);
    else if (url.pathname === "/v1/demo/issues") {
      try {
        response = Response.json(issues(url.searchParams));
      } catch {
        response = Response.json({ error: { code: "BAD", message: "Boom" } }, { status: 400 });
      }
    } else
      response = Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 });
    return Promise.resolve(response);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function issueCalls(fetcher: ReturnType<typeof serve>): string[] {
  return fetcher.mock.calls
    .map(([path]) => path)
    .filter((path) => path.startsWith("/v1/demo/issues"));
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
  vi.unstubAllGlobals();
});

describe("DemoIssuesPage", () => {
  it("lists issues with their sparkline and links, and marks the Issues tab", async () => {
    const fetcher = serve(() => ({ issues: [issue(1), issue(2)], nextCursor: null }));
    renderAt("/demo/issues");

    const link = await screen.findByRole("link", { name: "Error number 1" });
    expect(link).toHaveAttribute("href", `/demo/issues/${issue(1).id}`);
    expect(screen.getAllByText("3 events in the last 3 days")).toHaveLength(2);
    expect(screen.getByText("2 issues shown")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Issues" })).toHaveAttribute("aria-current", "page");
    expect(issueCalls(fetcher)).toEqual(["/v1/demo/issues?status=open&sort=last_seen&limit=25"]);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("reads filters from the URL and writes changes back", async () => {
    const fetcher = serve(() => ({ issues: [issue(1)], nextCursor: null }));
    const user = userEvent.setup();
    const router = renderAt("/demo/issues?level=warning&sort=events");

    await screen.findByRole("link", { name: "Error number 1" });
    expect(screen.getByLabelText("Level")).toHaveValue("warning");
    expect(issueCalls(fetcher)).toContain(
      "/v1/demo/issues?status=open&level=warning&sort=events&limit=25",
    );

    await screen.findByRole("option", { name: "1.4.1" });
    await user.selectOptions(screen.getByLabelText("Release"), "1.4.1");
    expect(router.state.location.search).toBe("?level=warning&release=1.4.1&sort=events");
    await vi.waitFor(() =>
      expect(issueCalls(fetcher)).toContain(
        "/v1/demo/issues?status=open&level=warning&release=1.4.1&sort=events&limit=25",
      ),
    );

    await user.type(screen.getByLabelText("Search"), "coupon");
    await vi.waitFor(() =>
      expect(router.state.location.search).toBe(
        "?level=warning&release=1.4.1&q=coupon&sort=events",
      ),
    );
    await vi.waitFor(() =>
      expect(issueCalls(fetcher).filter((path) => path.includes("q=c"))).toEqual([
        "/v1/demo/issues?status=open&level=warning&release=1.4.1&q=coupon&sort=events&limit=25",
      ]),
    );
  });

  it("loads the next page with the cursor and appends it", async () => {
    const fetcher = serve((params) =>
      params.get("cursor") === "page-2"
        ? { issues: [issue(3)], nextCursor: null }
        : { issues: [issue(1), issue(2)], nextCursor: "page-2" },
    );
    const user = userEvent.setup();
    renderAt("/demo/issues");

    expect(await screen.findByText("2 issues shown, more to load")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load more" }));

    const list = screen.getByRole("region", { name: "Issue list" });
    expect(await within(list).findByRole("link", { name: "Error number 3" })).toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("3 issues shown")).toBeInTheDocument();
    expect(issueCalls(fetcher)).toContain(
      "/v1/demo/issues?status=open&sort=last_seen&limit=25&cursor=page-2",
    );
  });

  it("explains an empty result and clears the filters", async () => {
    serve((params) =>
      params.get("q") ? { issues: [], nextCursor: null } : { issues: [issue(1)], nextCursor: null },
    );
    const user = userEvent.setup();
    const router = renderAt("/demo/issues?q=nothing");

    expect(await screen.findByText("No issues match these filters.")).toBeInTheDocument();
    expect(screen.getByLabelText("Search")).toHaveValue("nothing");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(await screen.findByRole("link", { name: "Error number 1" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect(screen.getByLabelText("Search")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("shows a retry on errors and a nudge when there are no issues at all", async () => {
    let fail = true;
    serve(() => {
      if (fail) {
        fail = false;
        throw new BadRequest();
      }
      return { issues: [], nextCursor: null };
    });
    const user = userEvent.setup();
    renderAt("/demo/issues");

    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const list = screen.getByRole("region", { name: "Issue list" });
    expect(await within(list).findByRole("link", { name: "Break the shop" })).toHaveAttribute(
      "href",
      "/demo",
    );
  });
});
