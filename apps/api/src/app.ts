import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import type { Redis } from "ioredis";
import type { DataSource } from "typeorm";
import { authRouter } from "./auth/auth-routes.js";
import { AuthService } from "./auth/auth-service.js";
import { deriveKeys } from "./auth/crypto.js";
import { requireAuth } from "./auth/require-auth.js";
import type { Env } from "./config/env.js";
import { demoRouter, type DemoLimits, type DemoRuntime } from "./demo/demo-routes.js";
import {
  createErrorHandler,
  notFoundHandler,
  type UnexpectedErrorHook,
} from "./http/error-handler.js";
import { createAuthLimits, DEFAULT_AUTH_LIMITS, type AuthLimitConfig } from "./http/rate-limits.js";
import { requestIdFor } from "./http/request-id.js";
import { ingestRouter } from "./ingest/ingest-routes.js";
import { meRouter } from "./me/me-routes.js";
import { projectsRouter } from "./projects/project-routes.js";
import type { EventsQueue } from "./queue/events-queue.js";

export interface AppDeps {
  env: Pick<
    Env,
    "NODE_ENV" | "CORS_ORIGINS" | "TRUST_PROXY_HOPS" | "AUTH_SECRET" | "TESTER_INGEST_ENABLED"
  >;
  logger: Logger;
  db: DataSource;
  redis: Redis;
  queue: EventsQueue;
  authLimits?: AuthLimitConfig;
  demo?: {
    enabled: boolean;
    runtime: () => DemoRuntime | undefined;
    limits?: DemoLimits;
  };
  onUnexpectedError?: UnexpectedErrorHook;
}

export function createApp({
  env,
  logger,
  db,
  redis,
  queue,
  authLimits = DEFAULT_AUTH_LIMITS,
  demo = { enabled: false, runtime: () => undefined },
  onUnexpectedError,
}: AppDeps) {
  const keys = deriveKeys(env.AUTH_SECRET);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(
    pinoHttp({
      logger,
      genReqId: requestIdFor,
      serializers: {
        req: (req: { id: unknown; method: unknown; url: unknown }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
      },
      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      exposedHeaders: ["X-Request-Id"],
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(
    "/v1/ingest",
    ingestRouter({ db, redis, queue, testerIngestEnabled: env.TESTER_INGEST_ENABLED }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/ready", async (req, res) => {
    try {
      await db.query("SELECT 1");
      await redis.ping();
      res.json({ status: "ready" });
    } catch (error) {
      req.log.error({ err: error }, "Readiness check failed");
      res.status(503).json({
        error: {
          code: "NOT_READY",
          message: "The database or queue is not reachable",
          requestId: req.id,
        },
      });
    }
  });

  app.use(
    "/v1/auth",
    authRouter(
      new AuthService(db, keys),
      env.NODE_ENV === "production",
      createAuthLimits(authLimits),
    ),
  );
  const authenticated = requireAuth(db, keys.jwtKey);
  app.use("/v1/me", meRouter(db, authenticated));
  app.use("/v1/projects", projectsRouter(db, authenticated));
  app.use(
    "/v1/demo",
    demoRouter({
      db,
      redis,
      ipKey: keys.ipKey,
      secureCookies: env.NODE_ENV === "production",
      ...demo,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(onUnexpectedError));

  return app;
}
