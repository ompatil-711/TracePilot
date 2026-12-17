import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../lib/api";
import type { AdminInvite, AdminSwitch, UserRole } from "../lib/endpoints";
import { createQueryClient } from "../lib/query-client";
import { routes } from "../routes";

const NOW = new Date().toISOString();
const SOON = new Date(Date.now() + 86_400_000).toISOString();

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function open(role: UserRole = "owner") {
  const calls: Call[] = [];
  let switches: AdminSwitch[] = [
    { name: "demo", enabled: true, locked: false, updatedAt: null },
    { name: "tester_signup", enabled: false, locked: false, updatedAt: NOW },
    { name: "tester_ingest", enabled: false, locked: true, updatedAt: null },
  ];
  let invites: AdminInvite[] = [
    {
      id: "i-used",
      status: "used",
      aiAllowed: false,
      createdAt: NOW,
      expiresAt: SOON,
      usedAt: NOW,
      usedBy: "tester@example.com",
    },
  ];
  let testersGone = false;
  let testerAi = false;
  const user = { id: "u1", email: "me@example.com", role, aiAllowed: false, expiresAt: null };

  function answer({ method, path, body }: Call): Response {
    if (path === "/health" || path === "/ready") return Response.json({ status: "ok" });
    if (path === "/v1/auth/refresh") return Response.json({ accessToken: "t", user });
    if (path === "/v1/me") return Response.json({ user, projects: [] });
    if (path === "/v1/projects") return Response.json({ projects: [] });
    if (path === "/v1/admin/usage") {
      return Response.json({
        day: "2026-12-12",
        testers: { events: 950, limit: 1000 },
        projects: [{ id: "p1", name: "Zenchat", kind: "owner", events: 12, limit: 50_000 }],
      });
    }
    if (path === "/v1/admin/queue") {
      return Response.json({
        counts: { waiting: 0, active: 0, delayed: 0, failed: 1, completed: 5 },
        failed: [{ id: "j1", projectId: "p1", attempts: 5, failedAt: NOW, reason: "db down" }],
      });
    }
    if (path === "/v1/admin/testers") {
      if (testersGone) return Response.json({ testers: [] });
      return Response.json({
        testers: [
          {
            id: "t1",
            email: "tester@example.com",
            createdAt: NOW,
            expiresAt: SOON,
            lastLoginAt: NOW,
            aiAllowed: testerAi,
            aiConsentAt: null,
            projects: 1,
            eventsToday: 1,
          },
        ],
      });
    }
    if (path === "/v1/admin/switches" && method === "GET") return Response.json({ switches });
    if (path === "/v1/admin/switches") {
      const change = body as { name: string; enabled: boolean };
      switches = switches.map((s) =>
        s.name === change.name ? { ...s, enabled: change.enabled } : s,
      );
      return Response.json({ switch: switches.find((s) => s.name === change.name) });
    }
    if (path === "/v1/admin/invites" && method === "GET") return Response.json({ invites });
    if (path === "/v1/admin/invites") {
      invites = [
        {
          id: "i-new",
          status: "unused",
          aiAllowed: false,
          createdAt: NOW,
          expiresAt: SOON,
          usedAt: null,
          usedBy: null,
        },
        ...invites,
      ];
      return Response.json({ code: "tpi_SECRETCODE", expiresAt: SOON }, { status: 201 });
    }
    if (path === "/v1/admin/testers/t1" && method === "PATCH") {
      testerAi = (body as { aiAllowed: boolean }).aiAllowed;
      return Response.json({ tester: {} });
    }
    if (path === "/v1/admin/testers/t1" && method === "DELETE") {
      testersGone = true;
      return new Response(null, { status: 204 });
    }
    if (path === "/v1/admin/invites/i-new" && method === "DELETE") {
      invites = invites.filter((invite) => invite.id !== "i-new");
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
  }

  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init?: RequestInit) => {
      const call: Call = {
        method: init?.method ?? "GET",
        path,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return Promise.resolve(answer(call));
    }),
  );
  const router = createMemoryRouter(routes, { initialEntries: ["/app/admin"] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  setAccessToken(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("admin page", () => {
  it("is closed to testers, with no link and no admin request", async () => {
    const calls = open("tester");
    expect(await screen.findByText(/only the site owner/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith("/v1/admin"))).toBe(false);
  });

  it("shows usage, the queue and testers to the owner", async () => {
    open();
    expect(await screen.findByText("950 of 1,000")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/app/admin");
    expect(screen.getByText("12 of 50,000")).toBeInTheDocument();
    expect(await screen.findByText("1 failed job")).toBeInTheDocument();
    expect(screen.getByText("db down")).toBeInTheDocument();
    const testers = await screen.findByRole("list", { name: "Testers" });
    expect(testers).toHaveTextContent("1 event today");
  });

  it("asks before turning something off, turns on directly, and locks what the server locks", async () => {
    const calls = open();
    const user = userEvent.setup();
    const changes = () => calls.filter((call) => call.method === "PATCH").map((call) => call.body);

    await user.click(await screen.findByRole("button", { name: "Turn off public demo" }));
    expect(changes()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Yes, turn it off" }));
    expect(await screen.findByRole("button", { name: "Turn on public demo" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Turn on tester signup" }));
    expect(
      await screen.findByRole("button", { name: "Turn off tester signup" }),
    ).toBeInTheDocument();
    expect(changes()).toEqual([
      { name: "demo", enabled: false },
      { name: "tester_signup", enabled: true },
    ]);

    expect(screen.getByText("Off in the server settings")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /tester events/i })).not.toBeInTheDocument();
  });

  it("creates an invite, shows the code once, and can cancel it", async () => {
    const calls = open();
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText("Code can be used for"), "3");
    await user.click(screen.getByRole("button", { name: "Create invite" }));

    const reveal = await screen.findByRole("region", { name: "New invite" });
    expect(within(reveal).getByRole("textbox")).toHaveValue("tpi_SECRETCODE");
    await user.click(within(reveal).getByRole("button", { name: "Copy code" }));
    expect(await navigator.clipboard.readText()).toBe("tpi_SECRETCODE");
    expect(within(reveal).getByRole("button", { name: "Code copied" })).toBeInTheDocument();
    expect(
      calls.find((call) => call.method === "POST" && call.path.includes("admin"))?.body,
    ).toEqual({ days: 3, aiAllowed: false });
    await user.click(within(reveal).getByRole("button", { name: "Done" }));
    expect(screen.queryByDisplayValue("tpi_SECRETCODE")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Cancel invite" }));
    await vi.waitFor(() => {
      expect(screen.queryByText("Not used yet")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Used by tester@example.com")).toBeInTheDocument();
  });

  it("deletes a tester only after a second, explicit yes", async () => {
    const calls = open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete now" }));
    const confirm = screen.getByRole("group", { name: "Delete tester@example.com" });
    await user.click(within(confirm).getByRole("button", { name: "Keep" }));
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Delete now" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("No testers yet.")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual([
      "/v1/admin/testers/t1",
    ]);
  });

  it("sends live AI permission with a new invite only when ticked", async () => {
    const calls = open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: /allow live ai/i }));
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    await screen.findByRole("region", { name: "New invite" });
    expect(
      calls.find((call) => call.method === "POST" && call.path.includes("admin"))?.body,
    ).toEqual({ days: 7, aiAllowed: true });
  });

  it("allows and removes live AI for a tester", async () => {
    const calls = open();
    const user = userEvent.setup();
    expect(await screen.findByText(/live AI not allowed/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Allow live AI for tester@example.com" }));
    expect(await screen.findByText(/live AI allowed, terms not confirmed yet/)).toBeInTheDocument();
    expect(
      calls.find((call) => call.method === "PATCH" && call.path.includes("testers"))?.body,
    ).toEqual({ aiAllowed: true });
    expect(
      screen.getByRole("button", { name: "Remove live AI for tester@example.com" }),
    ).toBeInTheDocument();
  });
});
