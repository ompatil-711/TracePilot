import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "./lib/query-client";
import { routes } from "./routes";

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ status: "ok" }))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("routes", () => {
  it("shows the home page with a way into the demo", async () => {
    renderAt("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/error tracking/i);
    expect(screen.getAllByRole("link", { name: /try the demo/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /skip to content/i })).toHaveAttribute("href", "#main");
    expect((await screen.findAllByText("Server ready")).length).toBeGreaterThan(0);
  });

  it("ends the home page with the developer and their links", () => {
    renderAt("/");
    const about = screen.getByRole("region", { name: "Om Patil" });
    const portfolio = within(about).getByRole("link", { name: /portfolio/i });
    expect(portfolio).toHaveAttribute("href", "https://www.ompatil.site");
    expect(portfolio).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(about).getByRole("link", { name: /github/i })).toHaveAttribute(
      "href",
      "https://github.com/ompatil-711",
    );
    expect(within(about).getByRole("link", { name: /linkedin/i })).toHaveAttribute(
      "target",
      "_blank",
    );
  });

  it("shows a not-found page for unknown paths", () => {
    renderAt("/nope");
    expect(screen.getByRole("heading", { name: /page not found/i })).toBeInTheDocument();
  });
});
