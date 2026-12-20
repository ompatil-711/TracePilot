# Benchmarks

Load tests for TracePilot's ingest pipeline and dashboard reads, run on 20 December 2026. These numbers describe one laptop, not the hosted service: the hosted API runs on Render's free plan with far less CPU. No load test was run against the hosted services.

## Setup

- Machine: AMD Ryzen 7 5800H (8 cores, 16 threads), 15 GB RAM, NVMe SSD, Windows 11, on mains power.
- Postgres 16 (pgvector image) and Redis 7.4 in Docker Desktop (WSL 2); Node.js 22; k6 in Docker.
- The API is the production build (`apps/api/dist/server.js`) with the events worker in the same process (`RUN_WORKER=true`), as on Render.
- A separate database (`tracepilot_bench`) and Redis database 1, so the development data is untouched. `npm run bench:setup -w apps/api` resets it and creates 300 projects with API keys, plus one project with 2,000 issues and 200,000 events for the read test.
- Each ingest request carries 10 events. Requests use the 300 keys in turn, because each key is limited to 600 events a minute; the test goes through the real rate limiter, key check and daily counter.
- `npm run bench:drain -w apps/api` measures how fast the worker writes events (events table and queue counts every 250 ms).
- One run per setting unless noted. Repeat runs of the same setting differed by up to about 2x in p95, so small differences are noise.

## How to run

```powershell
npm run build
node bench/env.mjs npm run bench:setup -w apps/api
node bench/env.mjs node apps/api/dist/server.js
docker run --rm -v "${PWD}/bench:/bench" -v "${PWD}/.local/bench:/data" grafana/k6 run -e MODE=spike -e RATE=200 /bench/k6/ingest.js
node bench/env.mjs npm run bench:drain -w apps/api -- --min 30000
docker run --rm -v "${PWD}/bench:/bench" -v "${PWD}/.local/bench:/data" grafana/k6 run -e RATE=30 /bench/k6/read.js
```

`bench:setup` writes the made-up bench owner and keys to `.local/bench/setup.json` (ignored by git). It refuses to reset a database whose name does not end in `_bench`.

## Results

### Ingest (worker concurrency 5, pool 10: the shipped defaults)

| Test                                            | Traffic                 | API p50     | API p95     | Errors             | Worker                | Backlog                              |
| ----------------------------------------------- | ----------------------- | ----------- | ----------- | ------------------ | --------------------- | ------------------------------------ |
| Load, 60 s                                      | 50 req/s = 500 events/s | 15 ms       | 19 ms       | 0                  | 483 events/s, kept up | peak 1,235                           |
| Load, 30 s (re-check)                           | 500 events/s            | 16 ms       | 24 ms       | 0                  | 456 events/s          | peak 1,857                           |
| Spike: 50 to 2,000 events/s for 30 s, then back | 71,740 events           | 22 to 25 ms | 35 to 77 ms | 0 (no 5xx, no 429) | 420 to 490 events/s   | peak 58,900, drained in 2.5 to 3 min |

The API accepts a spike four times faster than the worker can write it; the queue absorbs the difference and nothing is lost. Clients never wait for the worker.

### Worker concurrency (spike test)

| Concurrency, pool             | Worker              | API p95                                       |
| ----------------------------- | ------------------- | --------------------------------------------- |
| 5, 10 (default)               | 420 to 490 events/s | 35 to 77 ms                                   |
| 20, 10                        | 656 to 755 events/s | 207 ms (first run), 3.7 to 5.6 s (later runs) |
| 20, 25                        | 849 events/s        | 547 ms                                        |
| 20, worker in its own process | 612 to 829 events/s | 2.4 to 7 s                                    |

More concurrency makes the worker 40 to 70% faster but makes the API much slower, even when the worker runs in a separate process. During these runs Redis reached 99% CPU (Redis runs commands on one thread) while Postgres used about 2 of 16 cores. BullMQ runs several Lua scripts per job (about 0.17 ms each), and there is one job per event, so a faster worker crowds out the API's own enqueue calls. Decision: keep concurrency 5. `WORKER_CONCURRENCY` and `DB_POOL_SIZE` are now environment settings, so this can change without a code change.

### Events per request (500 events/s for 30 s, concurrency 5)

| Events per request | Requests per second asked | Accepted                                                                              | API p50 | API p95 | Worker       |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------------- | ------- | ------- | ------------ |
| 1                  | 500                       | 317 req/s (9,682 events; 5,319 requests never sent because the API could not keep up) | 1.15 s  | 1.88 s  | kept up      |
| 10                 | 50                        | all (15,010 events)                                                                   | 16 ms   | 25 ms   | 426 events/s |
| 50                 | 10                        | all (15,050 events)                                                                   | 24 ms   | 33 ms   | 450 events/s |

Each request pays a fixed cost (API key lookup, rate limit, daily-count transaction, one queue call), so sending events one by one is about 50 times slower per event at the API. Between 10 and 50 per request the difference is small. The Node.js SDK sends up to 20 events per request (or every 2 seconds), which sits in the good range; the API accepts at most 50.

### Dashboard reads (project with 2,000 issues and 200,000 events, 30 req/s for 45 s)

| Endpoint                                      | p50   | p95   | p99   |
| --------------------------------------------- | ----- | ----- | ----- |
| Issue list (open, 25 per page)                | 11 ms | 12 ms | 14 ms |
| Issue detail                                  | 11 ms | 12 ms | 14 ms |
| Project stats (7-day chart, totals, releases) | 61 ms | 65 ms | 74 ms |

0 failed requests out of 1,353.

Stats is the slowest. `EXPLAIN ANALYZE` on its two event queries:

| Query                                 | Plan                                                          | Time  | With a covering index   |
| ------------------------------------- | ------------------------------------------------------------- | ----- | ----------------------- |
| Events per day and level, last 7 days | Bitmap index scan on `(project_id, occurred_at)`, 50,395 rows | 31 ms | 25 ms (index-only scan) |
| Events per release                    | Parallel sequential scan of the project's 200,000 events      | 29 ms | 21 ms (index-only scan) |

Decision: no new index. It would save 5 to 8 ms per stats call, but every event insert would maintain two more indexes, and `events` is the table written most.

## Changes made from these tests

- Ingest now commits the daily-count transaction before adding jobs to Redis, and gives the count back if Redis fails (`apps/api/src/ingest/ingest-routes.ts`, tested). A database connection is no longer held while waiting for Redis. Measured with concurrency 20, this was not the cause of the slowdown above (old and new code were both slow), so no speed-up is claimed for it.
- `WORKER_CONCURRENCY` (default 5) and `DB_POOL_SIZE` (default 10) settings.
- None from the batch-size test: the SDK default (20 per request, flush every 2 seconds) was already in the fast range.

## Not done yet, and why

- **One queue job per ingest batch instead of per event.** This would cut Redis work per event roughly by the batch size and should let the worker go faster without slowing the API. It is not needed at current limits: an owner key is capped at 600 events a minute (10 a second) and a tester key at 20 a minute, far below the 500 events a second where Redis becomes the bottleneck. It needs care: jobs already queued in the old shape must still be processed after a deploy. Estimated 2 to 2.5 hours with tests and before/after measurements.
- **Stats at maximum volume.** An owner project may hold up to 1.5 million events (50,000 a day for 30 days); the release query would then read all of them. If that happens, add the release index above or keep a small per-release counter table.

## Lessons from the runs

- Some baseline runs were many times slower (p95 about 5.8 s instead of under 100 ms) with no code change. They happened while the laptop ran on battery (24% charge), which lowers CPU speed; on mains power the same test was fast again. Benchmark only on mains power, and repeat a baseline before trusting a change.
- A few requests failed with status 0 at 460 or more k6 virtual users. The API logged no errors; these were connections dropped between Docker and Windows, not server errors.
