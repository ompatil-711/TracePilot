import { parseArgs } from "node:util";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { createEventsQueue } from "../queue/events-queue.js";
import { createRedis } from "../queue/redis.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: {
    min: { type: "string", default: "1000" },
    timeout: { type: "string", default: "600" },
  },
});
const args = z
  .object({
    min: z.coerce.number().int().min(1),
    timeout: z.coerce.number().int().min(10).max(3600),
  })
  .parse(values);

const env = loadEnv(process.env);
const redis = createRedis(env.REDIS_URL);
const queue = createEventsQueue(redis);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

await withDatabase(async (db) => {
  const countEvents = async () =>
    Number((await db.query<{ n: number }[]>("SELECT count(*)::int AS n FROM events"))[0]?.n ?? 0);
  const base = await countEvents();
  const start = Date.now();
  const samples: { at: number; done: number }[] = [];
  let peakBacklog = 0;
  let idleSamples = 0;
  for (;;) {
    const done = (await countEvents()) - base;
    const counts = await queue.getJobCounts("waiting", "active", "delayed");
    const backlog = (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0);
    peakBacklog = Math.max(peakBacklog, backlog);
    samples.push({ at: Date.now() - start, done });
    idleSamples = done >= args.min && backlog === 0 ? idleSamples + 1 : 0;
    if (idleSamples >= 8) break;
    if (Date.now() - start > args.timeout * 1000) {
      console.log(JSON.stringify({ timedOut: true, done, counts }));
      return;
    }
    await sleep(250);
  }
  const total = samples.at(-1)!.done;
  const first = samples.find((sample) => sample.done >= total * 0.1)!;
  const last = samples.find((sample) => sample.done >= total * 0.9)!;
  const finished = samples.find((sample) => sample.done >= total)!;
  const steady = ((last.done - first.done) / Math.max(1, last.at - first.at)) * 1000;
  const failed = (await queue.getJobCounts("failed")).failed ?? 0;
  console.log(
    JSON.stringify({
      events: total,
      seconds: Number((finished.at / 1000).toFixed(1)),
      steadyEventsPerSecond: Math.round(steady),
      peakBacklog,
      failedJobs: failed,
    }),
  );
});
await queue.close();
await redis.quit();
