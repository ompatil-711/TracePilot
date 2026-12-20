import { createAiRuntime } from "./ai/ai-runtime.js";
import { loadEnv } from "./config/env.js";
import { createDataSource } from "./db/data-source.js";
import { createLogger } from "./logger.js";
import { createRedis } from "./queue/redis.js";
import { startAiWorker } from "./worker/ai-worker.js";
import { startEventsWorker } from "./worker/events-worker.js";
import { startMaintenance } from "./worker/maintenance.js";

const env = loadEnv(process.env);
const logger = createLogger(env);
const db = createDataSource(env);
const connection = createRedis(env.REDIS_URL, { forWorker: true });

try {
  await db.initialize();
  await connection.connect();
} catch (error) {
  logger.fatal(`Worker could not start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const ai = createAiRuntime(env, db, connection);
const worker = startEventsWorker({
  db,
  connection,
  logger,
  concurrency: env.WORKER_CONCURRENCY,
  scheduleEmbed: ai?.scheduleEmbed,
});
const aiWorker = ai
  ? startAiWorker({ db, connection, logger, embedder: ai.embedder, testerAiOn: ai.testerAiOn })
  : null;
const maintenance = await startMaintenance({ db, connection, logger });
logger.info(
  ai ? `Workers started, AI provider: ${ai.embedder.name}` : "Workers started, AI is off",
);

function shutdown(signal: string) {
  logger.info(`Received ${signal}, finishing current jobs`);
  void Promise.allSettled([
    worker.close(),
    aiWorker?.close(),
    maintenance.close(),
    ai?.queue.close(),
  ])
    .then(() => db.destroy())
    .then(() => connection.quit())
    .finally(() => process.exit(0));
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
