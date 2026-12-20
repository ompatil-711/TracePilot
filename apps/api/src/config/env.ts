import { AI_PROVIDERS } from "@tracepilot/ai";
import { z } from "zod";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

const originList = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(z.array(z.url({ protocol: /^https?$/ })));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  CORS_ORIGINS: originList,
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  TESTER_INGEST_ENABLED: z.stringbool().default(true),
  TESTER_SIGNUP_ENABLED: z.stringbool().default(true),
  TESTER_AI_ENABLED: z.stringbool().default(false),
  RUN_WORKER: z.stringbool().default(false),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  DB_POOL_SIZE: z.coerce.number().int().min(2).max(50).default(10),
  DEMO_ENABLED: z.stringbool().default(true),
  SELF_REPORT_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^tp_live_[A-Za-z0-9_-]{43}$/, "SELF_REPORT_KEY must be a TracePilot API key")
      .optional(),
  ),
  RENDER_GIT_COMMIT: z.string().max(100).optional(),
  AI_PROVIDER: z.enum(AI_PROVIDERS).default("off"),
  AI_EMBED_MODEL: z.string().min(1).max(100).default("gemini-embedding-001"),
  AI_LLM_MODEL: z.string().min(1).max(100).default("gemini-3.5-flash-lite"),
  GEMINI_API_KEY: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(20).max(200).optional(),
  ),
});

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const productionSafeEnv = envSchema.superRefine((env, ctx) => {
  if (env.AI_PROVIDER === "gemini" && !env.GEMINI_API_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["GEMINI_API_KEY"],
      message: "AI_PROVIDER=gemini needs GEMINI_API_KEY",
    });
  }
  if (env.NODE_ENV !== "production") return;
  const url = new URL(env.DATABASE_URL);
  const sslMode = url.searchParams.get("sslmode");
  if (!LOCAL_HOSTS.has(url.hostname) && sslMode !== "require" && sslMode !== "verify-full") {
    ctx.addIssue({
      code: "custom",
      path: ["DATABASE_URL"],
      message: "A remote database in production needs sslmode=require or sslmode=verify-full",
    });
  }
});

export type Env = z.infer<typeof envSchema>;

export const ENV_KEYS = Object.keys(envSchema.shape);

export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = productionSafeEnv.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
