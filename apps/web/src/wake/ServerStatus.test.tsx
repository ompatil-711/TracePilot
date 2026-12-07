import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerStatus } from "./ServerStatus";
import { WakeProvider } from "./WakeProvider";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ServerStatus", () => {
  it("shows ready once health and ready answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({ status: "ok" }))),
    );
    render(
      <WakeProvider>
        <ServerStatus />
      </WakeProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Checking the server");
    expect(await screen.findByText("Server ready")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });
});
