import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

interface FakeState {
  hasSession: boolean;
  triggersLeft: number;
  count: number;
  triggerError?: { status: number; code: string };
  issuesHang?: boolean;
}

const SCENARIOS = [
  {
    id: "break-checkout",
    title: "Break checkout",
    description: "Checkout reads a coupon that is not there.",
    notice: "A new issue appears.",
    events: 1,
  },
  {
    id: "send-50",
    title: "Send it 50 times",
    description: "The same bug 50 times.",
    notice: "Still only one checkout issue (grouping).",
    events: 50,
  },
];

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function fail(status: number, code: string): Response {
  return json({ error: { code, message: code } }, status);
}

function fakeServer(state: FakeState) {
  return vi.fn((path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (path === "/health" || path === "/ready") return Promise.resolve(json({ status: "ok" }));
    if (path === "/v1/demo/session" && method === "POST") {
      state.hasSession = true;
      return Promise.resolve(json({ projectId: "p", expiresAt: "2026-12-08T13:00:00.000Z" }, 201));
    }
    if (!state.hasSession) return Promise.resolve(fail(401, "DEMO_SESSION_REQUIRED"));
    if (path === "/v1/demo/session" && method === "DELETE") {
      state.hasSession = false;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (path === "/v1/demo/session") {
      return Promise.resolve(
        json({
          projectId: "p",
          expiresAt: "2026-12-08T13:00:00.000Z",
          triggersLeft: state.triggersLeft,
        }),
      );
    }
    if (path === "/v1/demo/scenarios") return Promise.resolve(json({ scenarios: SCENARIOS }));
    if (path === "/v1/demo/issues" && state.issuesHang) return new Promise<Response>(() => {});
    if (path === "/v1/demo/issues") {
      const issues =
        state.count === 0
          ? []
          : [
              {
                id: "11111111-1111-4111-8111-111111111111",
                title: "TypeError: Cannot read properties of undefined (reading 'code')",
                type: "TypeError",
                culprit: "applyCoupon",
                level: "error",
                status: "open",
                eventCount: state.count,
                firstSeen: new Date().toISOString(),
                lastSeen: new Date().toISOString(),
                resolvedAt: null,
                reopenedCount: 0,
              },
            ];
      return Promise.resolve(json({ issues }));
    }
    const trigger = /^\/v1\/demo\/scenarios\/([\w-]+)\/trigger$/.exec(path);
    if (trigger && method === "POST") {
      if (state.triggerError) {
        return Promise.resolve(fail(state.triggerError.status, state.triggerError.code));
      }
      const events = trigger[1] === "send-50" ? 50 : 1;
      state.count += events;
      state.triggersLeft -= 1;
      return Promise.resolve(json({ scenario: trigger[1], events, delivered: true }, 202));
    }
    return Promise.resolve(fail(404, "NOT_FOUND"));
  });
}

function renderDemo() {
  const router = createMemoryRouter(routes, { initialEntries: ["/demo"] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

let state: FakeState;

beforeEach(() => {
  state = { hasSession: false, triggersLeft: 10, count: 0 };
  vi.stubGlobal("fetch", fakeServer(state));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DemoPage", () => {
  it("starts a session, runs scenarios and shows grouping", async () => {
    const user = userEvent.setup();
    renderDemo();

    await user.click(await screen.findByRole("button", { name: /start the demo/i }));
    expect(await screen.findByText(/shares one sample shop/i)).toBeInTheDocument();
    expect(await screen.findByText(/no issues yet/i)).toBeInTheDocument();

    const first = screen.getByRole("article", { name: "Break checkout" });
    await user.click(within(first).getByRole("button", { name: "Run" }));
    expect(await within(first).findByText(/a new issue appears/i)).toBeInTheDocument();
    expect(await screen.findByText("new")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent(/1 event$/);

    const fifty = screen.getByRole("article", { name: "Send it 50 times" });
    await user.click(within(fifty).getByRole("button", { name: "Run" }));
    expect(await screen.findByText("+50")).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("51 events");
  });

  it("explains the per-session limit", async () => {
    state.hasSession = true;
    state.triggerError = { status: 429, code: "RATE_LIMITED" };
    const user = userEvent.setup();
    renderDemo();

    const card = await screen.findByRole("article", { name: "Break checkout" });
    await user.click(within(card).getByRole("button", { name: "Run" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/used your runs/i);
  });

  it("disables runs when none are left", async () => {
    state.hasSession = true;
    state.triggersLeft = 0;
    renderDemo();

    const card = await screen.findByRole("article", { name: "Break checkout" });
    expect(await screen.findByText(/used all ten runs/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Run" })).toBeDisabled();
  });

  it("keeps runs disabled until the issue list has loaded", async () => {
    state.hasSession = true;
    state.issuesHang = true;
    renderDemo();

    const card = await screen.findByRole("article", { name: "Break checkout" });
    expect(screen.getByText(/loading issues/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Run" })).toBeDisabled();
  });

  it("goes back to the start button after ending the demo", async () => {
    state.hasSession = true;
    const user = userEvent.setup();
    renderDemo();

    await user.click(await screen.findByRole("button", { name: /end demo/i }));
    expect(await screen.findByRole("button", { name: /start the demo/i })).toBeInTheDocument();
  });

  it("says when the demo is switched off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((path: string) =>
        Promise.resolve(path.startsWith("/v1/") ? fail(503, "DEMO_OFF") : json({ status: "ok" })),
      ),
    );
    renderDemo();
    expect(await screen.findByRole("alert")).toHaveTextContent(/switched off/i);
  });
});
