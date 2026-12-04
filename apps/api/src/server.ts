import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createDataSource } from "./db/data-source.js";

const env = loadEnv(process.env);
const dataSource = createDataSource(env);

try {
  await dataSource.initialize();
} catch (error) {
  console.error(`Could not connect to the database: ${describeError(error)}`);
  process.exit(1);
}
console.log("Connected to the database");

const server = createApp().listen(env.PORT, (error) => {
  if (error) {
    console.error(`Could not start the API: ${error.message}`);
    process.exit(1);
  }
  console.log(`API listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  server.close(() => {
    void dataSource.destroy().finally(() => process.exit(0));
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

function describeError(error: unknown): string {
  if (error instanceof AggregateError && error.message === "") {
    return error.errors.map(describeError).join("; ");
  }
  return error instanceof Error ? error.message : String(error);
}
