# Deploying TracePilot (free tier)

This guide puts TracePilot online for free. Every step says **what to do**, **why we do it this way**, **what happens behind the scenes**, **how to know it worked** and **what to do if it fails**. Read a step fully before clicking.

Rule for the whole guide: **no card, no billing.** If any screen asks for a card or a paid plan, stop and ask.

---

## Part 0: the big picture

### What will run where

```
                 your laptop                         the internet
 git push  ──►  GitHub (code + CI)  ──checks pass──►  Render (Singapore)
                                                      ├─ tracepilot-api    API + worker + nightly reset, one process
                                                      └─ tracepilot-queue  Redis-compatible queue, in memory
                                                             │
                                                             ▼ TLS
                                                      Neon (Singapore)     Postgres 16 database
 browser (later) ──────────────────────────────────►  Vercel               web app (Phase 4a)
```

| Part                                                  | Host                                 | Why this host                                                                                                                                             |
| ----------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API + events worker + maintenance (`RUN_WORKER=true`) | Render web service `tracepilot-api`  | Free Node.js web services; deploys from GitHub; reads `render.yaml`. Background workers are paid on Render, so the worker runs **inside** the API process |
| Queue (Redis)                                         | Render Key Value `tracepilot-queue`  | Free, in the same region and private network as the API, so the API reaches it fast and it's not exposed to the internet                                  |
| Database                                              | Neon project `tracepilot`            | Render's free Postgres is **deleted after 30 days**; Neon's free Postgres stays, sleeps when idle and has 1 GB per project                                |
| Web app (Phase 4a)                                    | Vercel (your existing Hobby account) | Best free host for static React apps; global CDN                                                                                                          |

### Why Singapore for everything

Each API request makes several database queries. If the API and the database were on different continents, every query would add ~150–250 ms. Same region keeps queries around 1–5 ms. Singapore is the closest free region to India for both Render and Neon.

### Why one file (`render.yaml`) instead of clicking in the dashboard

Clicked settings are invisible and easy to forget. `render.yaml` (a **Blueprint**) is in the repo, reviewed like code, and Render creates or updates the services to match it. If the account or a service is lost, the same file rebuilds everything. This idea is called **infrastructure as code**.

### Free-tier facts that shape the design

| Fact                                                                         | What it means for us                                 | How we handle it                                                                             |
| ---------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The API sleeps after 15 minutes without traffic; waking takes about a minute | First visit after a quiet period is slow             | The SDK retries for 2 minutes, so events aren't lost; the web app (4a) will show "waking up" |
| Render may restart the service at any time                                   | Work in progress can be cut                          | Graceful shutdown; worker jobs are idempotent (safe to run twice)                            |
| Free Key Value is in memory only                                             | A restart loses queued, not yet processed events     | Daily caps are in Postgres, so they survive; the README says this honestly                   |
| No shell, no one-off jobs on free services                                   | We can't run `npm run migrate` by hand on the server | Migrations run automatically at every start                                                  |
| 750 free instance hours per workspace per month                              | One always-on service uses ~730                      | Only one free web service in this workspace                                                  |
| Bandwidth over the free amount and no card                                   | Services pause until next month (no bill)            | Low limits; no load tests against hosted services                                            |

---

## Part 1: before deploying

### Step 1. Push the code and wait for CI

**Do:**

```powershell
git push
```

Then open GitHub → repository → **Actions** and wait for the latest run to be green.

**Why:** `render.yaml` says `autoDeployTrigger: checksPass`, so Render deploys only commits whose GitHub checks passed. Broken code (failing tests, lint errors, leaked secrets found by gitleaks) never reaches the server.

**Behind the scenes:** GitHub Actions starts a fresh Linux machine with Postgres and Redis, runs build, lint, format check, typecheck, all tests, `npm audit` and gitleaks.

**Worked if:** green tick on the commit. **If red:** open the failed step, fix locally, push again. Don't deploy a red commit.

### Step 2. Get the Neon connection string (the `DATABASE_URL`)

**Do:**

1. Neon console → project **tracepilot** → **Connect** (top left).
2. Choose: branch **production**, database **neondb**, role **neondb_owner**.
3. Turn **Connection pooling off**.
4. Copy the string. It looks like `postgresql://neondb_owner:<password>@ep-....ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require`.
5. Change the end so it is exactly `?sslmode=verify-full`. Remove `&channel_binding=require`, and use `verify-full` instead of `require`.
6. Keep it only in your clipboard or a password manager. **Never** paste it in chat, code, docs, screenshots or commit messages.

**Why pooling off:** the pooled address goes through PgBouncer in "transaction" mode, which is meant for many short-lived serverless functions. Our API is one long-running process with its own small pool of connections, so a direct connection is simpler and supports everything (row locks, transactions) without surprises.

**Why `sslmode=verify-full`:** the connection crosses the public internet, so it must be encrypted (**TLS**) and the server's certificate must be checked, or someone in between could pretend to be the database. `verify-full` checks that the certificate is valid **and** belongs to that host name. Our Node library (`pg`) already treats `require` like `verify-full` but prints a warning; writing `verify-full` is explicit and removes the warning. `channel_binding` is ignored by `pg`, so it's removed to avoid confusion.

**Safety net in our code:** in production, `apps/api/src/config/env.ts` refuses to start if a remote database URL has no `sslmode=require` or `verify-full`. A forgotten setting becomes a clear error at start instead of a silent, unencrypted connection.

---

## Part 2: create the services on Render

### Step 3. Create the Blueprint

**Do:** Render Dashboard → **New** → **Blueprint** → **Connect GitHub** (allow access to `ompatil-711/TracePilot` only, not all repositories) → choose the repo → branch `main`.

**Why only this repository:** least privilege. If the Render account were ever compromised, it could read only this public repo.

**Behind the scenes:** Render reads `render.yaml` from the repo root and shows the resources it will create:

- `tracepilot-api`, a free web service
- `tracepilot-queue`, a free Key Value instance

**Worked if:** you see both resources with plan **Free** and region **Singapore**.

### Step 4. Fill the values Render asks for

Render asks only for variables marked `sync: false` in `render.yaml`. `sync: false` means "this is secret or depends on the environment: ask in the dashboard, never store it in the file".

| Variable          | What to enter               | Why                                                                                                                                                           |
| ----------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`    | The Neon string from Step 2 | Secret; lives only in Render                                                                                                                                  |
| `CORS_ORIGINS`    | Leave **empty**             | Lists the websites allowed to call the API from a browser. The web app doesn't exist yet; empty means no browser site is allowed, which is the safest default |
| `SELF_REPORT_KEY` | Leave **empty**             | Turns on dogfooding later (Part 5). Empty = off                                                                                                               |

You don't enter these; `render.yaml` sets them:

| Variable                | Value                              | Why                                                                                                                                                               |
| ----------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`           | `generateValue: true`              | Render creates a random 256-bit secret. No human ever sees or types it, so it can't leak from a laptop or chat. It signs login tokens and derives the IP-hash key |
| `REDIS_URL`             | `fromService` → `tracepilot-queue` | Render fills in the queue's **internal** address, which works only inside Render's private network                                                                |
| `NODE_ENV`              | `production`                       | Turns on secure cookies, production config checks, and quieter errors                                                                                             |
| `NODE_VERSION`          | `22`                               | Same major Node version as on your laptop and in CI, so what passed tests is what runs                                                                            |
| `RUN_WORKER`            | `true`                             | Worker inside the API (background workers aren't free)                                                                                                            |
| `DEMO_ENABLED`          | `true`                             | The guided demo is on                                                                                                                                             |
| `TESTER_INGEST_ENABLED` | `false`                            | No invited testers until Phase 5; one less thing that can be abused                                                                                               |
| `TRUST_PROXY_HOPS`      | `1`                                | See Step 6                                                                                                                                                        |
| `LOG_LEVEL`             | `info`                             | Enough to debug, not noisy                                                                                                                                        |

**What happens if you get it wrong:** a missing or malformed value stops the start with `Invalid configuration: ...` naming the variable (zod check). Nothing half-works.

### Step 5. Apply and watch the first deploy

**Do:** click **Apply**. Open `tracepilot-queue` first and wait until it says **Available**. Then open `tracepilot-api` → **Logs**.

**Behind the scenes, in order:**

1. **Build** (once per deploy): `npm ci --include=dev && npm run build`.
   - `npm ci` installs exactly what `package-lock.json` says (repeatable builds).
   - `--include=dev` is needed because Render sets `NODE_ENV=production`, which makes npm skip devDependencies, but TypeScript (a devDependency) is needed to build.
   - `npm run build` compiles the packages in dependency order: `shared` → `pipeline` → `sdk-node` → `api`.
2. **Start** (every boot): `node apps/api/dist/db/migrate.js && exec node apps/api/dist/server.js`.
   - `migrate.js` runs pending migrations, each in its own transaction. The first time, all 3 run and create every table.
   - `&&` means the server starts **only if migrations succeeded**, so the app never runs against a half-updated schema.
   - `exec` replaces the shell with Node, so Render's stop signal (`SIGTERM`) reaches Node directly and graceful shutdown runs (finish current jobs, close connections).
3. **Server start-up** (`server.ts`): check env → connect DB → connect Redis → create queue → start worker and nightly scheduler → prepare demo (create `sample-shop` project, rotate its key, seed sample issues if empty) → listen on the `PORT` Render gives.
4. **Health check:** Render calls `GET /health`. Only when it answers 200 does traffic go to the new version. On later deploys, the old version keeps serving until then (no downtime), then gets `SIGTERM`.

**Worked if** the logs show, in order:

```
Ran 3 migration(s)                (later deploys: Database schema is up to date)
Connected to the database
Connected to Redis
Events worker running inside the API (RUN_WORKER=true)
Demo project ready
API listening on ...
```

and the service shows **Live**.

**Why `/health` doesn't check the database:** if the health check depended on Neon, a slow Neon wake-up would make Render think the API is broken and restart it in a loop. `/health` only says "the process is alive"; `/ready` (next step) checks the DB and Redis.

### Step 6. Why `TRUST_PROXY_HOPS=1`

Requests reach our app **through Render's proxy**, so the network address the app sees is the proxy's, not the visitor's. The proxy writes the visitor's real IP into the `X-Forwarded-For` header. `TRUST_PROXY_HOPS=1` tells Express to trust exactly one proxy in front of it, so `req.ip` becomes the real visitor IP. Per-IP limits (login attempts, demo sessions) depend on that.

- With `0`, every visitor would look like the same IP (the proxy), and one visitor could use up everyone's limits.
- With `true` (trust everything), a visitor could write a fake `X-Forwarded-For` and pretend to be a new IP each time, bypassing limits.

---

## Part 3: check that it works

The service URL is at the top of the `tracepilot-api` page, e.g. `https://tracepilot-api.onrender.com`. Below it's written as `$api`.

### Step 7. Liveness and readiness

```powershell
$api = "https://tracepilot-api.onrender.com"
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/ready"
```

**Expect:** `status: ok`, then `status: ready`. **Why both:** `/health` = the process runs; `/ready` = it can reach Postgres **and** Redis. If `/ready` fails, the logs say which one.

The first request after 15 idle minutes can take about a minute (cold start). That's normal on free hosting.

### Step 8. Run the demo against the real hosted pipeline

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod -Method Post "$api/v1/demo/session" -WebSession $s
Invoke-RestMethod "$api/v1/demo/scenarios" -WebSession $s
Invoke-RestMethod -Method Post "$api/v1/demo/scenarios/send-50/trigger" -WebSession $s
```

**Behind the scenes:** the session call sets the `tp_demo` cookie (kept in `$s`). The trigger runs the sample shop 50 times; the API's own SDK sends the 50 errors to its own `/v1/ingest`; they're queued in `tracepilot-queue`; the worker in the same process groups them.

**Expect:** `events: 50, delivered: true`.

### Step 9. See the grouped issue in the database

Neon console → **SQL Editor** → your database (`neondb` by default, or the name you chose):

```sql
select type, event_count, status
from issues i
join projects p on p.id = i.project_id
where p.slug = 'sample-shop'
order by event_count desc;
```

**Expect:** the `TypeError` row's `event_count` went up by 50 (seed 40 → 90), and there's still only **one** TypeError issue. That's grouping working on the hosted pipeline, the "done when" of Phase 3.

**Why the SQL editor:** the dashboard doesn't exist yet (Phase 4a). Reading the table directly proves the data really went through the pipeline.

---

## Part 4: owner account on production (once)

**Why from your laptop:** the free plan has no shell on the server, so the `owner:create` script runs on your laptop and connects to Neon over TLS.

In a **new** PowerShell window, at the repo root:

```powershell
$env:DATABASE_URL = [System.Net.NetworkCredential]::new("", (Read-Host "Neon connection string" -AsSecureString)).Password
npm run owner:create -w apps/api -- --email you@example.com
Remove-Item Env:DATABASE_URL
```

**Why `Read-Host -AsSecureString`:** typing the value at a prompt keeps it out of the PowerShell history file (pasting it into the command itself would save it there), and `-AsSecureString` shows `*` instead of the text, so the database password never appears on screen or in the terminal scrollback. Plain `Read-Host` echoes what you paste. The `NetworkCredential` part turns the hidden value back into a normal string for the variable.

**Why this talks to Neon and not the local DB:** a variable set in the shell wins over the same name in `.env` (that's how Node's `--env-file` works). `Remove-Item` clears it afterwards, so later commands use the local DB again.

**Worked if:** `Owner account created`. Run it once: the script refuses a second owner.

---

## Part 5: dogfooding (TracePilot reports its own errors)

**Why:** using your own product on itself finds real problems, and it's a strong interview story.

1. Log in on production and create an owner project (e.g. `tracepilot-self`) and a key for it:
   ```powershell
   $login = Invoke-RestMethod -Method Post "$api/v1/auth/login" -ContentType "application/json" -Body (@{ email = "<your email>"; password = [System.Net.NetworkCredential]::new("", (Read-Host "Password" -AsSecureString)).Password } | ConvertTo-Json)
   $auth = @{ Authorization = "Bearer $($login.accessToken)" }
   $project = Invoke-RestMethod -Method Post "$api/v1/projects" -Headers $auth -ContentType "application/json" -Body (@{ name = "TracePilot self" } | ConvertTo-Json)
   $key = Invoke-RestMethod -Method Post "$api/v1/projects/$($project.project.id)/keys" -Headers $auth -ContentType "application/json" -Body (@{ name = "self-report" } | ConvertTo-Json)
   $key.key | Set-Clipboard
   ```
   The key is shown **once**. It goes straight to the clipboard, not the screen.
2. Render → `tracepilot-api` → **Environment** → `SELF_REPORT_KEY` → paste → **Save**. Render redeploys.
3. **Worked if:** the log shows `TracePilot reports its own errors (SELF_REPORT_KEY set)`.

**Behind the scenes:** an unexpected 500 inside a route → error handler logs it → hook → SDK captures (route and request id only, never the body; redacted) → POST to `http://127.0.0.1:$PORT/v1/ingest` with this key → queue → worker → issue in `tracepilot-self`.

**Loop protection:** expected errors (4xx, known 503s) aren't reported, and errors inside `/v1/ingest` are **never** reported. Otherwise a broken ingest would report its own failure to itself, fail again, and loop.

---

## Part 6: switches

**Everyday way:** the admin page (`/app/admin`, site owner only) turns the demo, tester signup and tester events off and on at once, without a redeploy.

**Hard off:** the variables below win over the admin page. While one is `false`, the page shows "Off in the server settings" and cannot turn it on.

Change in Render → `tracepilot-api` → **Environment**. Saving redeploys (about a minute).

| Variable                      | Effect                                      | When to use                                |
| ----------------------------- | ------------------------------------------- | ------------------------------------------ |
| `DEMO_ENABLED=false`          | All `/v1/demo` routes answer 503 `DEMO_OFF` | Abuse, or the daily budget is being burned |
| `TESTER_INGEST_ENABLED=false` | Tester projects get 503 on ingest           | Default until Phase 5                      |
| `TESTER_SIGNUP_ENABLED=false` | Signup answers 503 `SIGNUP_PAUSED`          | Invite codes leaked                        |
| `RUN_WORKER=false`            | No worker inside the API                    | Only if a separate paid worker exists      |
| `SELF_REPORT_KEY` empty       | Dogfooding off                              | If self-reports become noisy               |

---

## Part 7: if something goes wrong

| Symptom (where you see it)                | Likely cause                          | Fix                                                                        |
| ----------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------- |
| Build fails: `tsc: not found` (build log) | devDependencies skipped               | The build command must keep `--include=dev`                                |
| `Invalid configuration ... sslmode` (log) | Neon string without SSL               | End the string with `?sslmode=verify-full` (Step 2)                        |
| `Invalid configuration ... <NAME>` (log)  | A variable is missing or wrong        | Fix it in Environment; the message names it                                |
| `Migrations failed: ...` (log)            | DB unreachable or a migration error   | Check `DATABASE_URL`; the server deliberately doesn't start                |
| `Could not connect to the database` (log) | Wrong string, or Neon compute waking  | Check the string; **Manual Deploy → Deploy latest commit**                 |
| `Could not connect to Redis` (log)        | Key Value not ready yet               | Wait until `tracepilot-queue` is Available, then redeploy                  |
| `/ready` answers 503                      | DB or Redis unreachable after start   | The log line `Readiness check failed` says which                           |
| Demo answers 503 `DEMO_NOT_READY`         | Demo setup failed at start            | Log: `Demo could not be prepared: ...`                                     |
| Trigger says `delivered: false`           | Ingest slow or limited at that moment | The SDK keeps retrying for 2 minutes; check the SQL again                  |
| Render rejects `autoDeployTrigger`        | Option name changed on Render's side  | Remove the line; Service → Settings → Auto-Deploy → "After CI checks pass" |
| Service shows "Suspended"                 | Free hours or bandwidth used up       | Wait for the next month; don't add a card                                  |

---

## Part 8: the web app on Vercel

**What:** the React app in `apps/web` is a set of static files (HTML, JS, CSS). Vercel serves them from its CDN for free and rebuilds on every push.

**Why Vercel and not Render for the web app:** static files need no server, so Vercel's CDN serves them fast from near the visitor and never sleeps. Only the API sleeps on Render.

**Why the API calls go through Vercel (rewrites):** `apps/web/vercel.json` forwards `/v1/*`, `/health` and `/ready` to the Render API. To the browser everything is on **one origin** (the Vercel URL), so:

- cookies (`tp_demo` with `Path=/v1`, the refresh cookie with `Path=/v1/auth`) are first-party and `SameSite=Strict` works;
- no CORS is needed, so `CORS_ORIGINS` on Render can stay empty;
- the browser never learns the Render URL, and there is no API URL to configure in the web app.

### Step 1. Import the project

1. Vercel → **Add New → Project** → import `ompatil-711/TracePilot`. (Grant access to this repo only if asked.)
2. **Root Directory:** `apps/web`. **Why:** the repo holds several apps; this tells Vercel which one to build. Vercel sees the npm workspaces and installs from the repo root.
3. **Framework Preset:** Vite (read from `vercel.json`). Build command and output (`dist`) stay default.
4. **Environment variables:** none. **Why:** every `VITE_` variable ends up in the browser, and the app needs none.
5. **Deploy.** No card is needed on Hobby. If Vercel asks for one, stop.

### Step 2. Check it

- Open the Vercel URL → the home page shows.
- Open `<vercel-url>/ready` → `{"status":"ready"}` (this went through the rewrite to Render; the first call after a sleep can take a minute).
- Open `<vercel-url>/demo` directly → the demo page, not a 404. **Why:** the last rewrite sends every unknown path to `index.html`, so React Router can handle it.

### Step 3. Security headers

`vercel.json` also sends a Content-Security-Policy (`script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`), `nosniff`, `no-referrer` and a Permissions-Policy. Check them with the browser dev tools → Network → the document → Response headers.

---

## Where the code for all this is

| File                                                      | Role                                                                          |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `render.yaml`                                             | The Blueprint: services, plans, region, build and start commands, environment |
| `apps/api/src/db/migrate.ts`                              | Runs pending migrations at start, then exits                                  |
| `apps/api/src/config/env.ts`                              | Validates every variable; production SSL rule                                 |
| `apps/api/src/server.ts`                                  | Start-up order, demo preparation, self reporting, graceful shutdown           |
| `apps/api/src/self-report.ts` and `http/error-handler.ts` | Dogfooding hook with loop protection                                          |
| `.github/workflows/ci.yml`                                | The checks that must pass before Render deploys                               |
