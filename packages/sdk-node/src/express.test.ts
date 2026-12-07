import { afterEach, describe, expect, it, vi } from "vitest";
import { TracePilot } from "./index.js";
import { FakeServer } from "./test-server.js";

let server: FakeServer | undefined;

afterEach(async () => {
  await TracePilot.close(10);
  await server?.stop();
});

describe("errorHandler", () => {
  it("captures the error with its route and passes it on", async () => {
    server = await new FakeServer().start();
    TracePilot.init({ apiKey: "tp_live_fake", endpoint: server.url, flushIntervalMs: 10 });
    const next = vi.fn();
    const error = new Error("checkout failed");
    TracePilot.errorHandler()(
      error,
      { method: "POST", originalUrl: "/checkout?coupon=SAVE10" },
      {},
      next,
    );
    expect(next).toHaveBeenCalledWith(error);
    await TracePilot.flush();
    const sent = server.received[0]?.body as { events: { context: { route: string } }[] };
    expect(sent.events[0]?.context.route).toBe("POST /checkout");
  });

  it("still passes the error on when TracePilot is not set up", () => {
    const next = vi.fn();
    const error = new Error("x");
    TracePilot.errorHandler()(error, {}, {}, next);
    expect(next).toHaveBeenCalledWith(error);
  });
});
