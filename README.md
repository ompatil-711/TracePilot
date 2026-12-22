<img src="apps/web/public/favicon.svg" alt="TracePilot logo" width="72" height="72" />

# TracePilot

Error tracking for Node.js apps. TracePilot collects errors from your app, removes secrets before they are stored, groups repeats of the same bug into one issue, and explains a new error using similar issues you have already fixed.

**[Try the live demo](https://tracepilot-tan.vercel.app/demo)** (no sign-up) · [SDK on npm](https://www.npmjs.com/package/tracepilot-node) · Demo video: _coming soon_

> The API runs on Render's free plan and sleeps when nobody is using it. The first visit can take about a minute while it wakes up; the page shows progress while you wait.

![The TracePilot home page](docs/screenshots/home.png)

## The problem

A running app throws the same error hundreds of times. Real problems get lost in the noise, secrets such as passwords and tokens end up in error logs, and each investigation starts from zero even when the team fixed the same bug last month.

## What it does

- **Groups repeats into issues.** Every error gets a fingerprint from its type, a cleaned-up message and the top frames of its stack, so 500 copies of one bug become one issue with a count and a 14-day chart.
- **Removes secrets before storing them.** Emails, phone numbers, card numbers, bearer tokens, JWTs, cloud and API keys, and fields named like `password` or `token` are replaced with `[REDACTED]`: in the SDK, again in the API before the queue, and again in the worker.
- **Never loses or double-counts an event.** The API puts events on a queue and answers at once; a worker writes them to Postgres. Sending the same event twice, or crashing the worker halfway, still counts each event exactly once.
- **Explains new errors with evidence.** "Explain with AI" finds similar past issues with vector search and asks Gemini for a likely cause and what to try, citing only issues it actually retrieved. If nothing similar exists, it says so instead of guessing.
- **Dashboard.** Overview with a 7-day chart, issue list with search, filters and sparklines, issue detail with stack trace, recent events, notes, and resolve, ignore and reopen. A resolved issue reopens by itself if the error comes back.
- **Guided public demo.** A sample shop you can break on purpose, on the real pipeline, with abuse limits.

| Overview                                                                                 | Issues                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Overview: open issues, events per day, noisiest issues](docs/screenshots/overview.png) | ![Issue list with search and filters](docs/screenshots/issues.png) |

| Secrets removed                                                                                       | AI explanation with a cited past fix                                        |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ![An issue whose email and password were replaced with REDACTED](docs/screenshots/issue-redacted.png) | ![AI explanation citing an older fixed issue](docs/screenshots/explain.png) |

## Try the demo

Open the [demo](https://tracepilot-tan.vercel.app/demo), start a session and press **Run** on one of the four scenarios, for example "Include a fake password". The error goes through the real SDK, API, queue and worker. Within a few seconds the issue list shows it, with the password and email replaced by `[REDACTED]`. Open the **Overview** and **Issues** tabs for the full dashboard, and the checkout error for an AI explanation.

Demo AI answers are generated once in advance, so visitors never trigger an AI call. The demo data is shared by all visitors and reset every night.

## Send errors from your app

```sh
npm install tracepilot-node
```

```js
import express from "express";
import TracePilot from "tracepilot-node";

TracePilot.init({
  apiKey: process.env.TRACEPILOT_KEY,
  endpoint: "https://tracepilot-tan.vercel.app",
  service: "my-api",
  environment: process.env.NODE_ENV,
});

const app = express();
// ... your routes
app.use(TracePilot.errorHandler());
```

The SDK batches up to 20 events (or sends every 2 seconds), retries while the server wakes up, and never throws into your code. Accounts are invite-only: you need an invite code, then you create a project and an API key in the dashboard. More in the [SDK README](packages/sdk-node/README.md).

## Measured results

All numbers come from tests in this repository, run on a laptop (Ryzen 7 5800H) with Postgres and Redis in Docker. They are local tests, not the free hosted service.

| What                   | Result                                                                                                                                            | Details                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Duplicates and crashes | 10,000 events with about 20% sent twice, worker killed after 3,000 and restarted: every event counted exactly once, 8 issues, zero duplicate rows | `apps/api/src/worker/pipeline.integration.test.ts` |
| Ingest under load      | 500 events/s: API p95 19 to 24 ms. Spike to 2,000 events/s: p95 under 80 ms, no errors, the queue drained in under 3 minutes                      | [benchmarks](docs/benchmarks.md)                   |
| Batching               | 1 event per request: p95 1.9 s. 10 per request: p95 25 ms                                                                                         | [benchmarks](docs/benchmarks.md)                   |
| Dashboard reads        | Project with 200,000 events: issue list p95 12 ms, overview p95 65 ms                                                                             | [benchmarks](docs/benchmarks.md)                   |
| AI retrieval           | hit@3 100% on a seeded set of 14 errors; prompt-injection cases handled safely 2/2                                                                | [AI evaluation](docs/ai-evaluation.md)             |
| Access control         | 51 routes, each called as 8 kinds of caller (site owner, member, viewer, outsider, expired session, demo visitor, API key, anonymous)             | `apps/api/src/http/route-policy.test.ts`           |
| Tests                  | 741 automated tests                                                                                                                               | `npm test`                                         |

## What is stored, and the limits of redaction

For each event TracePilot stores: error type and message, stack frames (file, function, line), level, time, service, environment, release, tags and a context object sent by the SDK. User ids passed to the SDK are hashed before they leave your app. IP addresses are stored only as hashes, and only for sign-in records and demo sessions.

Redaction is best effort. It catches the patterns above and secret-named fields, but it cannot recognise a secret with no known shape, such as a random password inside a free-text message with no `password=` before it, or a person's name. Send test data only. Text sent to Google for AI explanations is redacted first, but leaves TracePilot once sent; AI is off for testers.

Events are kept for 30 days (7 for testers); only the newest 100 events of an issue keep their full stack and context. Tester accounts and their data are deleted after 7 days. Full table in [security](docs/security.md#data-retention).

## Security

argon2id passwords; 15-minute access tokens with rotating refresh tokens and reuse detection; logout after 1 hour idle; invite-only sign-up; API keys stored only as hashes and shown once; every route declares its role and is tested for every kind of user; rate limits on sign-in, demo and ingest; per-project and global daily caps; strict CSP; errors logged without query values. CI runs tests, `npm audit`, gitleaks and Semgrep on every push. Full details, threat table and scan results in [docs/security.md](docs/security.md).

## Built with

TypeScript, Node.js with Express, PostgreSQL with pgvector, Redis with BullMQ, React with TanStack Query, Gemini for embeddings and explanations. Hosted on Render (API), Neon (Postgres) and Vercel (web), all on free plans.

## Run it locally

You need Node.js 22.19 or later, npm, and Docker.

```sh
git clone https://github.com/ompatil-711/TracePilot.git
cd TracePilot
npm install
cp .env.example .env
```

Edit `.env`: set `POSTGRES_PASSWORD` (and the same password in `DATABASE_URL`) and a random `AUTH_SECRET` of at least 32 characters. Then:

```sh
docker compose -f infra/docker-compose.yml up -d
npm run build
npm run migrate -w apps/api
npm run dev -w @tracepilot/api
npm run dev -w @tracepilot/web
```

Open http://localhost:5173 and try the demo. For an account of your own, create the owner with `npm run owner:create -w apps/api -- --email you@example.com` (it asks for the password). AI is off by default; set `AI_PROVIDER=gemini` and a free `GEMINI_API_KEY` from Google AI Studio to turn it on.

Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check`. Tests need the Docker Postgres and Redis running.

## Known limits

- One API instance on a free plan: it sleeps after 15 minutes idle, and the free Redis keeps queued events in memory, so events accepted but not yet processed can be lost if it restarts. Postgres is the source of truth for everything already processed.
- Node.js only. No source maps, alerts or organisations yet.
- Sign-in rate-limit counters are in memory and reset on restart.
- At more than about 500 events a second on one machine, Redis becomes the bottleneck because each event is its own queue job. The fix (one job per batch) is described in [benchmarks](docs/benchmarks.md); current rate limits keep traffic far below that.

## Set up the commit checks (for contributors)

1. Install [Gitleaks](https://github.com/gitleaks/gitleaks) and compare your download with the published checksums.
2. Turn on the hooks in your copy of the repository:

   ```sh
   git config core.hooksPath .githooks
   ```

3. If `gitleaks` is not on your `PATH`, tell the hook where it is:

   ```sh
   git config tracepilot.gitleaks "/path/to/gitleaks"
   ```

The hook blocks the commit if Gitleaks cannot be found. No scanner catches every secret, so keep real values in `.env`, which Git ignores.

## License

[MIT](LICENSE)
