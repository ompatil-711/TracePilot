import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { AppError } from "./errors.js";

interface HttpErrorLike {
  status?: unknown;
  type?: unknown;
}

function fromBodyParser(error: unknown): AppError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { status, type } = error as HttpErrorLike;
  if (type === "entity.parse.failed") {
    return new AppError(400, "INVALID_JSON", "The request body is not valid JSON");
  }
  if (type === "entity.too.large" || status === 413) {
    return new AppError(413, "PAYLOAD_TOO_LARGE", "The request body is too large");
  }
  if (type === "encoding.unsupported" || type === "charset.unsupported") {
    return new AppError(415, "UNSUPPORTED_ENCODING", "The request encoding is not supported");
  }
  return undefined;
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", "Route not found"));
};

export type UnexpectedErrorHook = (error: unknown, req: Request) => void;

export function createErrorHandler(onUnexpected?: UnexpectedErrorHook): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    const known = error instanceof AppError ? error : fromBodyParser(error);
    if (known) {
      if (known.status >= 500) req.log.error({ err: error }, "Request failed");
      res.status(known.status).json({
        error: {
          code: known.code,
          message: known.message,
          ...(known.details === undefined ? {} : { details: known.details }),
          requestId: req.id,
        },
      });
      return;
    }

    req.log.error({ err: error }, "Unexpected error");
    if (onUnexpected && !req.originalUrl.startsWith("/v1/ingest")) {
      try {
        onUnexpected(error, req);
      } catch (hookError) {
        req.log.warn({ err: hookError }, "Error report hook failed");
      }
    }
    res.status(500).json({
      error: { code: "INTERNAL", message: "Something went wrong", requestId: req.id },
    });
  };
}

export const errorHandler = createErrorHandler();
