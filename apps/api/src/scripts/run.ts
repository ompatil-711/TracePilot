import type { DataSource } from "typeorm";
import { loadEnv } from "../config/env.js";
import { createDataSource } from "../db/data-source.js";

export async function withDatabase(task: (db: DataSource) => Promise<void>): Promise<void> {
  const db = createDataSource(loadEnv(process.env));
  try {
    await db.initialize();
    await task(db);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (db.isInitialized) await db.destroy();
  }
}
