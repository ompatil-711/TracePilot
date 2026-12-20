import { createAiRuntime } from "./ai/ai-runtime.js";
import { createApp } from "./app.js";
import type { DemoRuntime } from "./demo/demo-routes.js";
import { prepareDemo } from "./demo/demo-setup.js";
import { loadEnv } from "./config/env.js";
import { createDataSource } from "./db/data-source.js";
import { createLogger } from "./logger.js";
import { createEventsQueue } from "./queue/events-queue.js";
import { createRedis } from "./queue/redis.js";
import { createSelfReporter } from "./self-report.js";
import { startAiWorker } from "./worker/ai-worker.js";
import { startEventsWorker } from "./worker/events-worker.js";
import { startMaintenance } from "./worker/maintenance.js";

const env = loadEnv(process.env);
const logger = createLogger(env);
const dataSource = createDataSource(env);
const redis = createRedis(env.REDIS_URL);

try {
  await dataSource.initialize();
} catch (error) {
  logger.fatal(`Could not connect to the database: ${describeError(error)}`);
  process.exit(1);
}
logger.info("Connected to the database");

try {
  await redis.connect();
  await redis.ping();
} catch (error) {
  logger.fatal(`Could not connect to Redis: ${describeError(error)}`);
  process.exit(1);
}
logger.info("Connected to Redis");

const queue = createEventsQueue(redis);

const ai = createAiRuntime(env, dataSource, redis);
logger.info(
  ai ? `AI provider: ${ai.embedder.name} (${ai.llm.model})` : "AI is off (AI_PROVIDER=off)",
);

const workerConnection = env.RUN_WORKER ? createRedis(env.REDIS_URL, { forWorker: true }) : null;
const worker = workerConnection
  ? startEventsWorker({
      db: dataSource,
      connection: workerConnection,
      logger,
      concurrency: env.WORKER_CONCURRENCY,
      scheduleEmbed: ai?.scheduleEmbed,
    })
  : null;
const aiWorker =
  workerConnection && ai
    ? startAiWorker({
        db: dataSource,
        connection: workerConnection,
        logger,
        embedder: ai.embedder,
        testerAiOn: ai.testerAiOn,
      })
    : null;
const maintenance = workerConnection
  ? await startMaintenance({ db: dataSource, connection: workerConnection, logger })
  : null;
if (worker) logger.info("Events worker running inside the API (RUN_WORKER=true)");

const loopbackUrl = `http://127.0.0.1:${env.PORT}`;

let demoRuntime: DemoRuntime | undefined;
if (env.DEMO_ENABLED) {
  try {
    demoRuntime = await prepareDemo(dataSource, loopbackUrl);
    logger.info("Demo project ready");
  } catch (error) {
    logger.error(`Demo could not be prepared: ${describeError(error)}`);
  }
}

const selfReport = env.SELF_REPORT_KEY
  ? createSelfReporter({
      apiKey: env.SELF_REPORT_KEY,
      endpoint: loopbackUrl,
      environment: env.NODE_ENV,
      release: env.RENDER_GIT_COMMIT,
    })
  : undefined;
if (selfReport) logger.info("TracePilot reports its own errors (SELF_REPORT_KEY set)");

const server = createApp({
  env,
  logger,
  db: dataSource,
  redis,
  queue,
  demo: { enabled: env.DEMO_ENABLED, runtime: () => demoRuntime },
  onUnexpectedError: selfReport?.hook,
  scheduleEmbed: ai?.scheduleEmbed,
  llm: ai?.llm,
}).listen(env.PORT, (error) => {
  if (error) {
    logger.fatal(`Could not start the API: ${error.message}`);
    process.exit(1);
  }
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down`);
  server.close(() => {
    void Promise.allSettled([
      demoRuntime?.client.close(2000),
      worker?.close(),
      aiWorker?.close(),
      maintenance?.close(),
      queue.close(),
      ai?.queue.close(),
    ])
      .then(() => dataSource.destroy())
      .then(() => Promise.allSettled([redis.quit(), workerConnection?.quit()]))
      .finally(() => process.exit(0));
  });
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

function describeError(error: unknown): string {
  if (error instanceof AggregateError && error.message === "") {
    return error.errors.map(describeError).join("; ");
  }
  return error instanceof Error ? error.message : String(error);
}
