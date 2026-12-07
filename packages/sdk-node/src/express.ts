import type { TracePilotClient } from "./client.js";

export interface RequestLike {
  method?: string;
  originalUrl?: string;
  url?: string;
}

export type NextFunction = (error?: unknown) => void;

export type ErrorHandler = (
  error: unknown,
  req: RequestLike,
  res: unknown,
  next: NextFunction,
) => void;

export function routeOf(req: RequestLike): string | undefined {
  const url = req.originalUrl ?? req.url;
  if (!url) return undefined;
  const path = url.split(/[?#]/)[0] ?? "";
  return req.method ? `${req.method} ${path}` : path;
}

export function createErrorHandler(getClient: () => TracePilotClient | undefined): ErrorHandler {
  return (error, req, _res, next) => {
    try {
      getClient()?.captureException(error, { route: routeOf(req) });
    } finally {
      next(error);
    }
  };
}
