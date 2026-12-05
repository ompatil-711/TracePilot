import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createDataSource } from "./db/data-source.js";
import { createLogger } from "./logger.js";

const env = loadEnv(process.env);
const logger = createLogger(env);
const dataSource = createDataSource(env);

try {
  await dataSource.initialize();
} catch (error) {
  logger.fatal(`Could not connect to the database: ${describeError(error)}`);
  process.exit(1);
}
logger.info("Connected to the database");

const server = createApp({ env, logger, db: dataSource }).listen(env.PORT, (error) => {
  if (error) {
    logger.fatal(`Could not start the API: ${error.message}`);
    process.exit(1);
  }
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down`);
  server.close(() => {
    void dataSource.destroy().finally(() => process.exit(0));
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
