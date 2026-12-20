import { pino, type Logger, type LoggerOptions } from "pino";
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

const MAX_CAUSE_DEPTH = 3;

export interface LoggedError {
  type: string;
  message: string;
  stack?: string;
  code?: string;
  cause?: LoggedError;
}

export function serializeError(error: unknown, depth = 0): LoggedError {
  if (!(error instanceof Error)) {
    return { type: typeof error, message: typeof error === "string" ? error : "Non-error thrown" };
  }
  const code = (error as { code?: unknown }).code;
  const logged: LoggedError = { type: error.constructor.name, message: error.message };
  if (error.stack) logged.stack = error.stack;
  if (typeof code === "string" || typeof code === "number") logged.code = String(code);
  if (error.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    logged.cause = serializeError(error.cause, depth + 1);
  }
  return logged;
}

export function loggerOptions(env: Pick<Env, "LOG_LEVEL">): LoggerOptions {
  return {
    level: env.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
    serializers: { err: serializeError },
  };
}

export function createLogger(env: Pick<Env, "LOG_LEVEL">): Logger {
  return pino(loggerOptions(env));
}
