import type { Request } from "express";
import { routeOf, TracePilotClient } from "tracepilot-node";
import type { UnexpectedErrorHook } from "./http/error-handler.js";

export interface SelfReportOptions {
  apiKey: string;
  endpoint: string;
  environment: string;
  release?: string;
}

export function createSelfReporter(options: SelfReportOptions): {
  client: TracePilotClient;
  hook: UnexpectedErrorHook;
} {
  const client = new TracePilotClient({
    apiKey: options.apiKey,
    endpoint: options.endpoint,
    service: "tracepilot-api",
    environment: options.environment,
    release: options.release?.slice(0, 12),
  });
  const hook = (error: unknown, req: Request) => {
    client.captureException(error, {
      route: routeOf(req),
      tags: typeof req.id === "string" ? { requestId: req.id } : {},
    });
  };
  return { client, hook };
}
