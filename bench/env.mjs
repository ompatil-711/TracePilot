import { spawn } from "node:child_process";

const root = new URL("../", import.meta.url);
process.loadEnvFile(new URL(".env", root));

const database = new URL(process.env.DATABASE_URL ?? "");
database.pathname = "/tracepilot_bench";
const redis = new URL(process.env.REDIS_URL ?? "");
redis.pathname = "/1";

const env = {
  ...process.env,
  NODE_ENV: "development",
  DATABASE_URL: database.href,
  REDIS_URL: redis.href,
  PORT: "4100",
  RUN_WORKER: process.env.BENCH_RUN_WORKER ?? "true",
  DEMO_ENABLED: "false",
  TESTER_INGEST_ENABLED: "false",
  AI_PROVIDER: "off",
  SELF_REPORT_KEY: "",
  LOG_LEVEL: process.env.BENCH_LOG_LEVEL ?? "warn",
};

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node bench/env.mjs <command> [args...]");
  process.exit(1);
}
const child = spawn(command, args, {
  cwd: root,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
