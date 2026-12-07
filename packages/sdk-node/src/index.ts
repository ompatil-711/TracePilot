import type { EventLevel } from "@tracepilot/shared";
import {
  TracePilotClient,
  type CaptureContext,
  type ClientStats,
  type TracePilotOptions,
} from "./client.js";
import { createErrorHandler, type ErrorHandler } from "./express.js";

export { TracePilotClient, type CaptureContext, type ClientStats, type TracePilotOptions };
export { parseStack } from "./stack.js";
export { routeOf, type ErrorHandler, type NextFunction, type RequestLike } from "./express.js";

export interface InitOptions extends TracePilotOptions {
  globalHandlers?: boolean;
  shutdownTimeoutMs?: number;
}

let client: TracePilotClient | undefined;
let handlersInstalled = false;

function installGlobalHandlers(shutdownTimeoutMs: number): void {
  if (handlersInstalled) return;
  handlersInstalled = true;
  const crash = (error: unknown) => {
    client?.captureException(error, { tags: { handled: "no" } });
    console.error(error);
    void (client?.flush(shutdownTimeoutMs) ?? Promise.resolve(true)).finally(() => process.exit(1));
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
}

export const TracePilot = {
  init(options: InitOptions): TracePilotClient {
    client = new TracePilotClient(options);
    if (options.globalHandlers) installGlobalHandlers(options.shutdownTimeoutMs ?? 2000);
    return client;
  },
  captureException(error: unknown, context?: CaptureContext): string | undefined {
    return client?.captureException(error, context);
  },
  captureMessage(message: string, level?: EventLevel, context?: CaptureContext) {
    return client?.captureMessage(message, level, context);
  },
  flush(timeoutMs?: number): Promise<boolean> {
    return client?.flush(timeoutMs) ?? Promise.resolve(true);
  },
  close(timeoutMs?: number): Promise<boolean> {
    return client?.close(timeoutMs) ?? Promise.resolve(true);
  },
  errorHandler(): ErrorHandler {
    return createErrorHandler(() => client);
  },
  getClient(): TracePilotClient | undefined {
    return client;
  },
};

export default TracePilot;
