import { pino, type Logger } from "pino";
import type { Env } from "./config/env.js";

export const REDACTED_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  "password",
  "token",
  "apiKey",
  "inviteCode",
  "*.password",
  "*.token",
  "*.apiKey",
  "*.inviteCode",
];

export function createLogger(env: Pick<Env, "LOG_LEVEL">): Logger {
  return pino({
    level: env.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
  });
}
