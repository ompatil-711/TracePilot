import { loadEnv } from "./config/env.js";
import { createDataSource } from "./db/data-source.js";
import { createLogger } from "./logger.js";
import { createRedis } from "./queue/redis.js";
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

const worker = startEventsWorker({ db, connection, logger });
const maintenance = await startMaintenance({ db, connection, logger });
logger.info("Events and maintenance workers started");

function shutdown(signal: string) {
  logger.info(`Received ${signal}, finishing current jobs`);
  void Promise.allSettled([worker.close(), maintenance.close()])
    .then(() => db.destroy())
    .then(() => connection.quit())
    .finally(() => process.exit(0));
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
