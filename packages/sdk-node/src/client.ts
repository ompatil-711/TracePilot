import { createHash, randomUUID } from "node:crypto";
import { redactEvent } from "@tracepilot/pipeline";
import { EVENT_LIMITS, type EventLevel, type TraceEvent } from "@tracepilot/shared";
import { parseStack } from "./stack.js";

export interface TracePilotOptions {
  apiKey?: string;
  endpoint: string;
  service?: string;
  environment?: string;
  release?: string;
  enabled?: boolean;
  redact?: boolean;
  maxBufferSize?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  timeoutMs?: number;
  retryWindowMs?: number;
  retryBaseMs?: number;
  retryMaxDelayMs?: number;
  beforeSend?: (event: TraceEvent) => TraceEvent | null;
  debug?: boolean;
  fetch?: typeof fetch;
}

export interface CaptureContext {
  route?: string;
  userId?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  fingerprint?: string;
  level?: EventLevel;
}

export interface ClientStats {
  captured: number;
  sent: number;
  dropped: number;
  buffered: number;
}

type SendResult = "sent" | "rejected" | { retryAfterMs?: number };

const MAX_EVENT_BYTES = 64 * 1024;

function hashUser(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 16);
}

function retryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (typeof value === "string") return new Error(value);
  try {
    return new Error(`Non-error thrown: ${JSON.stringify(value)}`);
  } catch {
    return new Error("Non-error thrown");
  }
}

function safeJson(value: unknown): Record<string, unknown> {
  try {
    const text = JSON.stringify(value ?? {});
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return { note: "context could not be serialised" };
  }
}

export class TracePilotClient {
  private readonly options: Required<
    Omit<TracePilotOptions, "apiKey" | "service" | "environment" | "release" | "beforeSend">
  > &
    Pick<TracePilotOptions, "apiKey" | "service" | "environment" | "release" | "beforeSend">;
  private readonly buffer: { event: TraceEvent; firstTry?: number }[] = [];
  private readonly seen = new WeakSet<object>();
  private timer: NodeJS.Timeout | undefined;
  private sending: Promise<void> | undefined;
  private pausedUntil = 0;
  private attempt = 0;
  private closed = false;
  private stats = { captured: 0, sent: 0, dropped: 0 };

  constructor(options: TracePilotOptions) {
    this.options = {
      enabled: true,
      redact: true,
      maxBufferSize: 100,
      batchSize: 20,
      flushIntervalMs: 2000,
      timeoutMs: 5000,
      retryWindowMs: 120_000,
      retryBaseMs: 1000,
      retryMaxDelayMs: 30_000,
      debug: false,
      fetch: globalThis.fetch,
      ...options,
    };
    this.options.batchSize = Math.min(Math.max(1, this.options.batchSize), EVENT_LIMITS.batchSize);
    this.options.endpoint = this.options.endpoint.replace(/\/+$/, "");
  }

  get isEnabled(): boolean {
    return this.options.enabled && Boolean(this.options.apiKey) && !this.closed;
  }

  getStats(): ClientStats {
    return { ...this.stats, buffered: this.buffer.length };
  }

  captureException(error: unknown, context: CaptureContext = {}): string | undefined {
    try {
      if (!this.isEnabled) return undefined;
      if (typeof error === "object" && error !== null) {
        if (this.seen.has(error)) return undefined;
        this.seen.add(error);
      }
      const err = toError(error);
      return this.capture(
        {
          type: err.name || "Error",
          message: err.message,
          stack: parseStack(err.stack),
          level: context.level ?? "error",
        },
        context,
      );
    } catch {
      return undefined;
    }
  }

  captureMessage(
    message: string,
    level: EventLevel = "info",
    context: CaptureContext = {},
  ): string | undefined {
    try {
      if (!this.isEnabled) return undefined;
      return this.capture({ type: "Message", message: String(message), stack: [], level }, context);
    } catch {
      return undefined;
    }
  }

  async flush(timeoutMs = 5000): Promise<boolean> {
    try {
      const deadline = Date.now() + timeoutMs;
      while (this.buffer.length > 0 && Date.now() < deadline) {
        const wait = this.pausedUntil - Date.now();
        if (wait > 0) {
          if (Date.now() + wait > deadline) return false;
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
        await this.sendOnce();
      }
      return this.buffer.length === 0;
    } catch {
      return false;
    }
  }

  async close(timeoutMs = 5000): Promise<boolean> {
    const done = await this.flush(timeoutMs);
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    return done;
  }

  private capture(
    base: Pick<TraceEvent, "type" | "message" | "stack" | "level">,
    context: CaptureContext,
  ): string | undefined {
    const tags: Record<string, string> = { ...(context.tags ?? {}) };
    if (context.userId) tags.user = hashUser(context.userId);
    const contextData = safeJson({
      ...(context.extra ?? {}),
      ...(context.route ? { route: context.route } : {}),
    });

    let event: TraceEvent | null = {
      eventId: randomUUID(),
      timestamp: new Date().toISOString(),
      level: base.level,
      type: base.type.slice(0, EVENT_LIMITS.typeLength),
      message: base.message.slice(0, EVENT_LIMITS.messageLength),
      stack: base.stack,
      service: this.options.service,
      environment: this.options.environment,
      release: this.options.release,
      context: contextData,
      tags,
      fingerprint: context.fingerprint,
    };
    if (this.options.redact) event = redactEvent(event);
    if (this.options.beforeSend) {
      try {
        event = this.options.beforeSend(event);
      } catch {
        this.log("beforeSend threw; event kept");
      }
      if (!event) return undefined;
    }
    if (JSON.stringify(event).length > MAX_EVENT_BYTES) {
      event = { ...event, context: { note: "context too large, removed" } };
    }

    this.stats.captured++;
    this.buffer.push({ event });
    while (this.buffer.length > this.options.maxBufferSize) {
      this.buffer.shift();
      this.stats.dropped++;
    }
    this.schedule(this.buffer.length >= this.options.batchSize ? 0 : this.options.flushIntervalMs);
    return event.eventId;
  }

  private schedule(delayMs: number): void {
    if (this.closed || this.buffer.length === 0) return;
    const wait = Math.max(delayMs, this.pausedUntil - Date.now());
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.sendOnce().then(() => this.schedule(this.options.flushIntervalMs));
    }, wait);
    this.timer.unref();
  }

  private sendOnce(): Promise<void> {
    this.sending ??= this.doSend().finally(() => {
      this.sending = undefined;
    });
    return this.sending;
  }

  private async doSend(): Promise<void> {
    if (this.buffer.length === 0 || Date.now() < this.pausedUntil) return;
    const batch = this.buffer.slice(0, this.options.batchSize);
    const now = Date.now();
    for (const item of batch) item.firstTry ??= now;

    const result = await this.post(batch.map((item) => item.event));
    if (result === "sent" || result === "rejected") {
      this.buffer.splice(0, batch.length);
      if (result === "sent") this.stats.sent += batch.length;
      else this.stats.dropped += batch.length;
      this.attempt = 0;
      this.pausedUntil = 0;
      return;
    }

    const oldest = batch[0]?.firstTry ?? now;
    if (Date.now() - oldest > this.options.retryWindowMs) {
      this.buffer.splice(0, batch.length);
      this.stats.dropped += batch.length;
      this.attempt = 0;
      this.pausedUntil = 0;
      this.log("gave up on a batch after the retry window");
      return;
    }
    const backoff = Math.min(
      this.options.retryMaxDelayMs,
      this.options.retryBaseMs * 2 ** this.attempt,
    );
    const jittered = backoff / 2 + Math.random() * (backoff / 2);
    this.attempt++;
    this.pausedUntil = Date.now() + Math.max(jittered, result.retryAfterMs ?? 0);
  }

  private async post(events: TraceEvent[]): Promise<SendResult> {
    try {
      const response = await this.options.fetch(`${this.options.endpoint}/v1/ingest`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": this.options.apiKey ?? "" },
        body: JSON.stringify({ events }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return "sent";
      if (response.status === 429 || response.status >= 500) {
        return { retryAfterMs: retryAfter(response.headers.get("retry-after")) };
      }
      this.log(`TracePilot refused the batch (HTTP ${response.status}); dropped`);
      return "rejected";
    } catch {
      return {};
    }
  }

  private log(message: string): void {
    if (this.options.debug) console.warn(`[tracepilot] ${message}`);
  }
}
