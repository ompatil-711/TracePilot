import { ingestBatchSchema } from "@tracepilot/shared";
import { afterEach, describe, expect, it } from "vitest";
import { TracePilotClient, type TracePilotOptions } from "./client.js";
import { FakeServer, freePort, hang, reply } from "./test-server.js";

const KEY = "tp_live_test_key_for_fake_server_only";
let servers: FakeServer[] = [];
let clients: TracePilotClient[] = [];

afterEach(async () => {
  for (const client of clients) await client.close(10);
  for (const server of servers) await server.stop();
  servers = [];
  clients = [];
});

async function setup(options: Partial<TracePilotOptions> = {}) {
  const server = await new FakeServer().start();
  servers.push(server);
  const client = new TracePilotClient({
    apiKey: KEY,
    endpoint: server.url,
    service: "shop-api",
    flushIntervalMs: 20,
    retryBaseMs: 20,
    retryMaxDelayMs: 100,
    ...options,
  });
  clients.push(client);
  return { server, client };
}

describe("sending", () => {
  it("sends a valid batch with the API key", async () => {
    const { server, client } = await setup();
    const id = client.captureException(new TypeError("boom"), {
      route: "POST /checkout",
      tags: { region: "ap-south" },
    });
    expect(await client.flush()).toBe(true);
    expect(server.received).toHaveLength(1);
    expect(server.received[0]?.apiKey).toBe(KEY);
    const batch = ingestBatchSchema.parse(server.received[0]?.body);
    const event = batch.events[0];
    expect(event?.eventId).toBe(id);
    expect(event?.type).toBe("TypeError");
    expect(event?.service).toBe("shop-api");
    expect(event?.context.route).toBe("POST /checkout");
    expect(event?.stack[0]?.inApp).toBe(true);
    expect(event?.stack[0]?.file).toContain("client.test.ts");
  });

  it("splits large bursts into batches of at most batchSize", async () => {
    const { server, client } = await setup({ batchSize: 10 });
    for (let i = 0; i < 25; i++) client.captureMessage(`m${i}`);
    await client.flush();
    expect(server.received.map((r) => (r.body as { events: unknown[] }).events.length)).toEqual([
      10, 10, 5,
    ]);
  });

  it("sends on its own timer without flush", async () => {
    const { server, client } = await setup();
    client.captureMessage("hello");
    await expect.poll(() => server.events.length, { timeout: 2000 }).toBe(1);
  });

  it("redacts before the event leaves the app", async () => {
    const { server, client } = await setup();
    client.captureException(new Error("login failed for om@example.com password=hunter2"), {
      extra: { body: { password: "pw" } },
      userId: "user-42",
    });
    await client.flush();
    const raw = JSON.stringify(server.received[0]?.body);
    expect(raw).not.toContain("om@example.com");
    expect(raw).not.toContain("hunter2");
    expect(raw).not.toContain("user-42");
    expect(raw).toContain("[REDACTED]");
  });
});

describe("never hurts the host app", () => {
  it("accepts anything thrown without throwing", async () => {
    const { client } = await setup();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => client.captureException(null)).not.toThrow();
    expect(() => client.captureException("plain string")).not.toThrow();
    expect(() => client.captureException(42)).not.toThrow();
    expect(() => client.captureException(circular)).not.toThrow();
    expect(() => client.captureException(new Error("x"), { extra: circular })).not.toThrow();
    expect(await client.flush()).toBe(true);
    expect(client.getStats().sent).toBe(5);
  });

  it("does nothing without an API key", async () => {
    const { server, client } = await setup({ apiKey: undefined });
    expect(client.captureException(new Error("x"))).toBeUndefined();
    await client.flush();
    expect(server.received).toHaveLength(0);
  });

  it("keeps memory bounded and drops the oldest events", async () => {
    const { server, client } = await setup({ maxBufferSize: 5, flushIntervalMs: 60_000 });
    server.respondWith(hang);
    for (let i = 0; i < 12; i++) client.captureMessage(`m${i}`);
    expect(client.getStats()).toMatchObject({ buffered: 5, dropped: 7 });
  });

  it("captures the same error object once", async () => {
    const { client } = await setup();
    const error = new Error("twice");
    client.captureException(error);
    client.captureException(error);
    expect(client.getStats().captured).toBe(1);
  });

  it("survives a beforeSend that throws, and lets beforeSend drop events", async () => {
    const { server, client } = await setup({
      beforeSend: (event) => {
        if (event.message === "drop me") return null;
        if (event.message === "explode") throw new Error("bad hook");
        return { ...event, tags: { ...event.tags, checked: "yes" } };
      },
    });
    client.captureMessage("drop me");
    client.captureMessage("explode");
    client.captureMessage("keep");
    await client.flush();
    expect(server.events.map((e) => e.message)).toEqual(["explode", "keep"]);
  });
});

describe("retries", () => {
  it("retries 503 and 429, honouring Retry-After", async () => {
    const { server, client } = await setup();
    server.respondWith(reply(503), reply(429, { "retry-after": "0" }), reply(202));
    client.captureMessage("eventually");
    expect(await client.flush(5000)).toBe(true);
    expect(server.received).toHaveLength(3);
    expect(client.getStats()).toMatchObject({ sent: 1, dropped: 0 });
  });

  it("does not retry a batch the server refuses", async () => {
    const { server, client } = await setup();
    server.respondWith(reply(400));
    client.captureMessage("bad");
    await client.flush();
    expect(server.received).toHaveLength(1);
    expect(client.getStats()).toMatchObject({ sent: 0, dropped: 1, buffered: 0 });
  });

  it("times out a hanging server and retries", async () => {
    const { server, client } = await setup({ timeoutMs: 100 });
    server.respondWith(hang);
    client.captureMessage("slow");
    expect(await client.flush(5000)).toBe(true);
    expect(server.events.map((e) => e.message)).toEqual(["slow"]);
  });

  it("waits for a sleeping server to wake up (cold start)", async () => {
    const port = await freePort();
    const client = new TracePilotClient({
      apiKey: KEY,
      endpoint: `http://127.0.0.1:${port}`,
      flushIntervalMs: 20,
      retryBaseMs: 50,
      retryMaxDelayMs: 200,
    });
    clients.push(client);
    client.captureMessage("while asleep");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(client.getStats().buffered).toBe(1);

    const server = await new FakeServer().start(port);
    servers.push(server);
    await expect.poll(() => server.events.length, { timeout: 3000 }).toBe(1);
  });

  it("gives up after the retry window", async () => {
    const { server, client } = await setup({ retryWindowMs: 150 });
    server.respondWith(...Array.from({ length: 50 }, () => reply(503)));
    client.captureMessage("lost");
    await expect.poll(() => client.getStats().dropped, { timeout: 3000 }).toBe(1);
    expect(client.getStats().buffered).toBe(0);
  });
});
