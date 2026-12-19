import type { LlmProvider } from "@tracepilot/ai";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import type { Redis } from "ioredis";
import type { DataSource } from "typeorm";
import { adminRouter } from "./admin/admin-routes.js";
import { createSwitches } from "./admin/switches.js";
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
import { requestLogger } from "./http/request-logger.js";
import { ingestRouter } from "./ingest/ingest-routes.js";
import { meRouter } from "./me/me-routes.js";
import { projectsRouter } from "./projects/project-routes.js";
import type { EmbedScheduler } from "./queue/ai-queue.js";
import type { EventsQueue } from "./queue/events-queue.js";

export interface AppDeps {
  env: Pick<
    Env,
    | "NODE_ENV"
    | "CORS_ORIGINS"
    | "TRUST_PROXY_HOPS"
    | "AUTH_SECRET"
    | "TESTER_INGEST_ENABLED"
    | "TESTER_SIGNUP_ENABLED"
    | "TESTER_AI_ENABLED"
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
  scheduleEmbed?: EmbedScheduler | undefined;
  llm?: LlmProvider | undefined;
  explainPerWindow?: number;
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
  scheduleEmbed,
  llm,
  explainPerWindow,
}: AppDeps) {
  const keys = deriveKeys(env.AUTH_SECRET);
  const switches = createSwitches(db, {
    demo: demo.enabled,
    tester_signup: env.TESTER_SIGNUP_ENABLED,
    tester_ingest: env.TESTER_INGEST_ENABLED,
    tester_ai: env.TESTER_AI_ENABLED,
  });
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(requestLogger(logger));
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
    ingestRouter({ db, redis, queue, testerIngestOpen: () => switches.isOn("tester_ingest") }),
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
      () => switches.isOn("tester_signup"),
    ),
  );
  const authenticated = requireAuth(db, keys.jwtKey);
  app.use(
    "/v1/me",
    meRouter(db, authenticated, () => switches.isOn("tester_ai")),
  );
  app.use(
    "/v1/projects",
    projectsRouter(db, authenticated, {
      scheduleEmbed,
      llm,
      testerAiOn: () => switches.isOn("tester_ai"),
      explainPerWindow,
    }),
  );
  app.use("/v1/admin", adminRouter({ db, queue, switches, requireAuth: authenticated }));
  app.use(
    "/v1/demo",
    demoRouter({
      db,
      redis,
      ipKey: keys.ipKey,
      secureCookies: env.NODE_ENV === "production",
      isOpen: () => switches.isOn("demo"),
      runtime: demo.runtime,
      limits: demo.limits,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(onUnexpectedError));

  return app;
}
