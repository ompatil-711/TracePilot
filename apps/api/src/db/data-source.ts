import { DataSource } from "typeorm";
import type { Env } from "../config/env.js";
import { entities } from "./entities/index.js";
import { migrations } from "./migrations/index.js";

export function createDataSource(env: Env): DataSource {
  return new DataSource({
    type: "postgres",
    url: env.DATABASE_URL,
    entities,
    migrations,
    synchronize: false,
    migrationsRun: false,
    uuidExtension: "pgcrypto",
    connectTimeoutMS: 5000,
    poolSize: env.DB_POOL_SIZE,
  });
}
