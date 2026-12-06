import { parseArgs } from "node:util";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { Project } from "../db/entities/project.js";
import { createEventsQueue, enqueueEvents } from "../queue/events-queue.js";
import { createRedis } from "../queue/redis.js";
import { generateEvents } from "../seed/generate-events.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    count: { type: "string", default: "200" },
    seed: { type: "string", default: "42" },
  },
});

const args = z
  .object({
    project: z.string().min(1).max(100),
    count: z.coerce.number().int().min(1).max(20_000),
    seed: z.coerce.number().int().min(0),
  })
  .safeParse(values);

const env = loadEnv(process.env);

if (!args.success) {
  console.error("Usage: npm run seed:events -- --project <slug> [--count 200] [--seed 42]");
  process.exitCode = 1;
} else if (env.NODE_ENV === "production") {
  console.error("Seeding is for local development only.");
  process.exitCode = 1;
} else {
  const { project: slug, count, seed } = args.data;
  await withDatabase(async (db) => {
    const project = await db.getRepository(Project).findOneBy({ slug });
    if (!project) throw new Error(`No project with slug "${slug}"`);

    const redis = createRedis(env.REDIS_URL);
    const queue = createEventsQueue(redis);
    try {
      const receivedAt = new Date().toISOString();
      const events = generateEvents({ count, seed });
      for (let i = 0; i < events.length; i += 500) {
        await enqueueEvents(
          queue,
          events
            .slice(i, i + 500)
            .map(({ event }) => ({ projectId: project.id, receivedAt, event })),
        );
      }
      console.log(`Queued ${count} events for "${slug}". Start the worker to process them.`);
    } finally {
      await queue.close();
      await redis.quit();
    }
  });
}
