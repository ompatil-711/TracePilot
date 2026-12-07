import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Received {
  apiKey: string | undefined;
  body: unknown;
}

export type Responder = (res: ServerResponse) => void;

export const reply =
  (status: number, headers: Record<string, string> = {}): Responder =>
  (res) => {
    res.writeHead(status, headers).end("{}");
  };
export const hang: Responder = () => undefined;

export class FakeServer {
  readonly received: Received[] = [];
  private readonly script: Responder[] = [];
  private server: Server | undefined;
  private hanging: ServerResponse[] = [];
  port = 0;

  respondWith(...responders: Responder[]): this {
    this.script.push(...responders);
    return this;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  get events(): { eventId: string; message: string }[] {
    return this.received.flatMap(
      ({ body }) => (body as { events: { eventId: string; message: string }[] }).events,
    );
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const responder = this.script.shift() ?? reply(202);
        if (responder === hang) {
          this.hanging.push(res);
          return;
        }
        const header = req.headers["x-api-key"];
        this.received.push({
          apiKey: Array.isArray(header) ? header[0] : header,
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
        });
        responder(res);
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(port, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }

  async stop(): Promise<void> {
    for (const res of this.hanging) res.destroy();
    this.hanging = [];
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve());
  }
}

export async function freePort(): Promise<number> {
  const probe = await new FakeServer().start();
  const { port } = probe;
  await probe.stop();
  return port;
}
