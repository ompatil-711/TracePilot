import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DataSource } from "typeorm";
import { entities } from "../db/entities/index.js";
import { migrations } from "../db/migrations/index.js";

const ENV_FILE = fileURLToPath(new URL("../../../../.env", import.meta.url));

function baseDatabaseUrl(): URL {
  if (!process.env.DATABASE_URL && existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const value = process.env.DATABASE_URL;
  if (!value) {
    throw new Error("Tests need DATABASE_URL and the local database (docker compose up)");
  }
  return new URL(value);
}

export function testDatabaseName(): string {
  const name = `${baseDatabaseUrl().pathname.slice(1)}_test`;
  if (!/^[a-z0-9_]+_test$/.test(name)) throw new Error(`Unsafe test database name: ${name}`);
  return name;
}

export function testDatabaseUrl(): string {
  const url = baseDatabaseUrl();
  url.pathname = `/${testDatabaseName()}`;
  return url.toString();
}

export function testRedisUrl(): string {
  baseDatabaseUrl();
  return process.env.REDIS_URL ?? "redis://localhost:6379";
}

export function adminDatabaseUrl(): string {
  return baseDatabaseUrl().toString();
}

export function createTestDataSource(url = testDatabaseUrl()): DataSource {
  return new DataSource({
    type: "postgres",
    url,
    entities,
    migrations,
    synchronize: false,
    uuidExtension: "pgcrypto",
  });
}

const TABLES = [
  "switches",
  "demo_sessions",
  "events",
  "ai_explanations",
  "issue_notes",
  "issues",
  "audit_log",
  "api_keys",
  "project_members",
  "projects",
  "refresh_tokens",
  "invites",
  "usage_counters",
  "users",
];

export async function resetDatabase(db: DataSource): Promise<void> {
  await db.query(`TRUNCATE ${TABLES.map((table) => `"${table}"`).join(", ")} CASCADE`);
}
