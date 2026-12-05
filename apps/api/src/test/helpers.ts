import { pino } from "pino";
import { createApp } from "../app.js";

export const silentLogger = pino({ level: "silent" });

export function testApp(corsOrigins: string[] = ["http://localhost:5173"]) {
  return createApp({
    env: { CORS_ORIGINS: corsOrigins, TRUST_PROXY_HOPS: 0 },
    logger: silentLogger,
  });
}

export interface ErrorBody {
  code: string;
  message: string;
  requestId?: string;
  details?: { path: string; message: string }[];
}

export function errorOf(res: { body: unknown }): ErrorBody {
  return (res.body as { error: ErrorBody }).error;
}
