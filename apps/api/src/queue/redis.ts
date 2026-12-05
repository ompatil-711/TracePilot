import { Redis } from "ioredis";

export function createRedis(url: string, options: { forWorker?: boolean } = {}): Redis {
  return new Redis(url, {
    maxRetriesPerRequest: options.forWorker ? null : 1,
    connectTimeout: 5000,
    lazyConnect: true,
  });
}
