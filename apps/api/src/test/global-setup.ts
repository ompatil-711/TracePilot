import { DataSource } from "typeorm";
import { adminDatabaseUrl, createTestDataSource, testDatabaseName } from "./database.js";

export default async function setup(): Promise<void> {
  const name = testDatabaseName();
  const admin = new DataSource({ type: "postgres", url: adminDatabaseUrl() });
  await admin.initialize();
  try {
    const rows: unknown[] = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      name,
    ]);
    if (rows.length === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.destroy();
  }

  const db = createTestDataSource();
  await db.initialize();
  try {
    await db.dropDatabase();
    await db.runMigrations();
  } finally {
    await db.destroy();
  }
}
