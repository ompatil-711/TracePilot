import { loadEnv } from "../config/env.js";
import { createLogger } from "../logger.js";
import { createDataSource } from "./data-source.js";

const env = loadEnv(process.env);
const logger = createLogger(env);
const db = createDataSource(env);

try {
  await db.initialize();
  const ran = await db.runMigrations({ transaction: "each" });
  logger.info(
    { migrations: ran.map((migration) => migration.name) },
    ran.length > 0 ? `Ran ${ran.length} migration(s)` : "Database schema is up to date",
  );
} catch (error) {
  logger.fatal(`Migrations failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (db.isInitialized) await db.destroy();
}
