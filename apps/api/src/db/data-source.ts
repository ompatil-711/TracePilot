import { DataSource } from "typeorm";
import type { Env } from "../config/env.js";

export function createDataSource(env: Env): DataSource {
  return new DataSource({
    type: "postgres",
    url: env.DATABASE_URL,
    entities: [],
    synchronize: false,
    connectTimeoutMS: 5000,
  });
}
