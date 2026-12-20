# Security

How TracePilot protects accounts, projects and the data it receives, and what is still open. Updated every phase.

Last update: Phase 7.7 (final review of Phase 7), 20 December 2026.

## Threats and what stops them

| Asset         | Threat                                                  | Mitigation                                                                                                                                                                                                                                                                                              | Status |
| ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Accounts      | Brute force, credential stuffing                        | argon2id passwords; login limited per IP and per email; same answer for unknown email and wrong password; invite-only signup                                                                                                                                                                            | Done   |
| Sessions      | Token theft, replay                                     | 15-minute access token (HS256, issuer and audience checked); refresh token in an httpOnly, SameSite=Strict cookie scoped to `/v1/auth`, Secure in production; rotation with reuse detection                                                                                                             | Done   |
| Project data  | IDOR (reading another user's project by changing an id) | Every project route checks membership and role; non-members get 404; cross-project tests                                                                                                                                                                                                                | Done   |
| API keys      | Leak                                                    | Only SHA-256 hash and prefix stored; full key shown once; revoke; header redacted in logs                                                                                                                                                                                                               | Done   |
| Invites       | Reuse, guessing                                         | 144-bit random codes, hash stored, single use, expiry, row lock during signup                                                                                                                                                                                                                           | Done   |
| Logs          | Secrets in logs                                         | pino redaction of auth, cookie and key headers and secret-named fields; request bodies not logged; errors logged through an allow-list, so database query values never reach logs                                                                                                                       | Done   |
| Errors        | Leaking internals                                       | One error handler; 500s return a generic message and a request ID                                                                                                                                                                                                                                       | Done   |
| Database      | SQL injection                                           | TypeORM with parameters only; no string-built SQL from user input                                                                                                                                                                                                                                       | Done   |
| Ingest        | Flooding, giant payloads                                | API key required; 512 kb body limit; 1 to 50 events per batch; long fields clipped; per-key per-minute limit in Redis; daily caps per project and for all testers in Postgres; tester off switch                                                                                                        | Done   |
| Stored events | Secrets and personal data                               | Redaction in the SDK, in the API before the queue, again in the worker, and before any text goes to the AI; retention and a per-issue cap; failed jobs deleted after 7 days                                                                                                                             | Done   |
| Dashboard     | XSS via error content                                   | React escaping; no `dangerouslySetInnerHTML` anywhere; strict CSP with no inline scripts; stacks and AI answers shown as plain text                                                                                                                                                                     | Done   |
| Demo          | Abuse, quota exhaustion                                 | Fixed scenarios only; 5 sessions per IP per hour; 10 triggers per session per 10 min; 1,000 demo events per day checked before queueing; nightly reset; `DEMO_ENABLED` off switch; demo key kept in memory and rotated at start                                                                         | Done   |
| AI            | Prompt injection, made-up answers, data sent to Google  | Error text wrapped as untrusted data; no tools; answers checked against a schema; citations checked against the issues actually retrieved; retrieval from the same project only; explain limited (10 per 15 minutes) and cached; AI off by default and off for testers; text redacted before it is sent | Done   |
| Supply chain  | Malicious dependency                                    | Lockfile; `npm audit`, gitleaks and Semgrep in CI; GitHub Actions pinned to commit SHAs; Dependabot; Trivy filesystem scan by hand                                                                                                                                                                      | Done   |

## Authentication

- **Passwords:** argon2id, memory 19 MiB, 2 iterations, parallelism 1 (OWASP minimum). Tester and signup passwords 10 to 128 characters; owner 12 to 128.
- **Access token:** JWT, HS256 only, 15 minutes, issuer `tracepilot-api`, audience `tracepilot-web`. Each request also reloads the user, so deleted or expired accounts are refused at once.
- **Refresh token:** 32 random bytes, 14 days, stored as SHA-256. Every refresh issues a new token and marks the old one replaced. Presenting a replaced token revokes the whole login family and writes `auth.refresh_reuse_detected` to the audit log. Logout revokes the family.
- **Keys:** one `AUTH_SECRET` (at least 32 characters) in the environment. Separate keys for JWT signing and IP hashing are derived from it with HKDF.
- **Rate limits** (in memory, per API instance): login 5 failures per email and 20 per IP in 15 minutes; signup 5 per IP per hour; refresh 60 per IP in 15 minutes. Successful logins are not counted. Answer: 429 `RATE_LIMITED`.
- **Testers:** accounts expire after 7 days; one project, one active key.

## Authorisation

- Deny by default: every router mounts its check (login, API key, demo session, site owner or project role) for all the routes it holds, so a new route is protected unless it is deliberately public.
- Project roles: viewer < member < owner. A signed-in user who is not a member gets 404, so a project's existence is not revealed; a member with too low a role gets 403.
- Admin routes need the site owner; testers get 403. Failed-job reasons are redacted and event data is never returned.
- Demo sessions see only the demo project: a real project's issue id through a demo route gives 404.
- Ingest uses project API keys (`X-Api-Key`), checked by hash; revoked and unknown keys are refused the same way.
- The table below is the source of truth (`apps/api/src/http/route-policy.ts`). `route-policy.test.ts` fails if the app serves a route that is not in it, or the other way round, and calls every route as eight callers (anonymous, API key, demo session, site owner, project member, project viewer, a tester from another project, an expired tester) to check that exactly the listed callers pass. Regenerate this table with `npm run docs:routes -w apps/api`.

<!-- route-table:start -->

| Access           | Who passes                                                         |
| ---------------- | ------------------------------------------------------------------ |
| `public`         | Anyone. Rate limited where it matters.                             |
| `api_key`        | A valid, unrevoked project API key (x-api-key). Not a user login.  |
| `demo`           | A live demo session cookie. Sees only the demo project.            |
| `signed_in`      | Any signed-in, unexpired user (site owner or tester).              |
| `site_owner`     | The single site owner. Testers get 403.                            |
| `project_viewer` | Member of this project with role viewer or above. Others get 404.  |
| `project_member` | Member of this project with role member or above. Viewers get 403. |
| `project_owner`  | Owner of this project. Members and viewers get 403.                |

| Method | Path                                       | Access           | Why                                                 | Audit log                                                               |
| ------ | ------------------------------------------ | ---------------- | --------------------------------------------------- | ----------------------------------------------------------------------- |
| GET    | `/health`                                  | `public`         | Liveness check for the host                         | read only                                                               |
| GET    | `/ready`                                   | `public`         | Readiness check (database and Redis)                | read only                                                               |
| POST   | `/v1/ingest`                               | `api_key`        | SDK sends events                                    | none: High volume; counted per day in usage counters                    |
| POST   | `/v1/auth/signup`                          | `public`         | Needs a valid invite code                           | `auth.signup`, `auth.signup_refused`                                    |
| POST   | `/v1/auth/login`                           | `public`         | Rate limited per email and IP                       | `auth.login`, `auth.login_failed`, `auth.login_expired`                 |
| POST   | `/v1/auth/refresh`                         | `public`         | Needs the refresh cookie                            | `auth.refresh_reuse_detected`                                           |
| POST   | `/v1/auth/logout`                          | `public`         | Ends the cookie's session                           | `auth.logout`                                                           |
| GET    | `/v1/me`                                   | `signed_in`      | Own account                                         | read only                                                               |
| GET    | `/v1/me/ai`                                | `signed_in`      | Own AI access state                                 | read only                                                               |
| POST   | `/v1/me/ai-consent`                        | `signed_in`      | Own consent                                         | `ai.consent_given`                                                      |
| DELETE | `/v1/me/ai-consent`                        | `signed_in`      | Withdraw own consent                                | `ai.consent_withdrawn`                                                  |
| GET    | `/v1/projects`                             | `signed_in`      | Lists only own projects                             | read only                                                               |
| POST   | `/v1/projects`                             | `signed_in`      | Creates a project the caller owns                   | `project.created`                                                       |
| GET    | `/v1/projects/:id`                         | `project_viewer` | Project details                                     | read only                                                               |
| GET    | `/v1/projects/:id/stats`                   | `project_viewer` | Dashboard numbers                                   | read only                                                               |
| PATCH  | `/v1/projects/:id`                         | `project_owner`  | Rename or change settings                           | `project.renamed`                                                       |
| DELETE | `/v1/projects/:id`                         | `project_owner`  | Deletes all its data                                | `project.deleted`                                                       |
| GET    | `/v1/projects/:id/keys`                    | `project_owner`  | Key prefixes only                                   | read only                                                               |
| POST   | `/v1/projects/:id/keys`                    | `project_owner`  | Key shown once                                      | `api_key.created`                                                       |
| DELETE | `/v1/projects/:id/keys/:keyId`             | `project_owner`  | Revoke a key                                        | `api_key.revoked`                                                       |
| GET    | `/v1/projects/:id/issues`                  | `project_viewer` | Issue list                                          | read only                                                               |
| GET    | `/v1/projects/:id/issues/:issueId`         | `project_viewer` | Issue detail                                        | read only                                                               |
| GET    | `/v1/projects/:id/issues/:issueId/similar` | `project_viewer` | Similar issues in the same project only             | read only                                                               |
| GET    | `/v1/projects/:id/issues/:issueId/explain` | `project_viewer` | Stored explanation; never calls the AI              | read only                                                               |
| POST   | `/v1/projects/:id/issues/:issueId/explain` | `project_member` | May call the AI; also needs the AI gates and limits | `ai.explanation_generated`                                              |
| PATCH  | `/v1/projects/:id/issues/:issueId`         | `project_member` | Resolve, ignore, reopen                             | `issue.resolved`, `issue.ignored`, `issue.reopened`, `issue.note_added` |
| POST   | `/v1/projects/:id/issues/:issueId/notes`   | `project_member` | Add a note                                          | `issue.note_added`                                                      |
| GET    | `/v1/admin/invites`                        | `site_owner`     | Invite list                                         | read only                                                               |
| POST   | `/v1/admin/invites`                        | `site_owner`     | Code shown once                                     | `invite.created`                                                        |
| DELETE | `/v1/admin/invites/:inviteId`              | `site_owner`     | Cancel an invite                                    | `invite.cancelled`                                                      |
| GET    | `/v1/admin/testers`                        | `site_owner`     | Tester list                                         | read only                                                               |
| PATCH  | `/v1/admin/testers/:userId`                | `site_owner`     | AI permission or expiry for a tester                | `tester.ai_allowed`, `tester.ai_removed`                                |
| DELETE | `/v1/admin/testers/:userId`                | `site_owner`     | Delete a tester and their data                      | `tester.deleted`                                                        |
| GET    | `/v1/admin/usage`                          | `site_owner`     | Usage and testers                                   | read only                                                               |
| GET    | `/v1/admin/queue`                          | `site_owner`     | Queue health                                        | read only                                                               |
| GET    | `/v1/admin/switches`                       | `site_owner`     | Kill switches                                       | read only                                                               |
| PATCH  | `/v1/admin/switches`                       | `site_owner`     | Turn features on or off                             | `switch.turned_on`, `switch.turned_off`                                 |
| POST   | `/v1/demo/session`                         | `public`         | Starts a demo; sessions per IP limited              | none: Anonymous; limited per IP and kept in demo_sessions               |
| GET    | `/v1/demo/session`                         | `demo`           | Own demo session                                    | read only                                                               |
| DELETE | `/v1/demo/session`                         | `demo`           | End own demo session                                | none: Ends the visitor's own demo session only                          |
| GET    | `/v1/demo/scenarios`                       | `demo`           | Scenario list                                       | read only                                                               |
| GET    | `/v1/demo/stats`                           | `demo`           | Demo dashboard numbers                              | read only                                                               |
| GET    | `/v1/demo/issues`                          | `demo`           | Demo issues only                                    | read only                                                               |
| GET    | `/v1/demo/issues/:issueId`                 | `demo`           | Demo issue detail                                   | read only                                                               |
| GET    | `/v1/demo/issues/:issueId/similar`         | `demo`           | Stored vectors; no AI call                          | read only                                                               |
| GET    | `/v1/demo/issues/:issueId/explain`         | `demo`           | Pre-generated answer; no AI call                    | read only                                                               |
| PATCH  | `/v1/demo/issues/:issueId`                 | `demo`           | Limited actions per session                         | `issue.resolved`, `issue.ignored`, `issue.reopened`, `issue.note_added` |
| POST   | `/v1/demo/issues/:issueId/notes`           | `demo`           | Limited notes per session                           | `issue.note_added`                                                      |
| POST   | `/v1/demo/scenarios/:id/trigger`           | `demo`           | Limited triggers per session and per day            | none: Sends made-up sample events; limited per session and per day      |

<!-- route-table:end -->

## Audit log

- Every route that changes something declares the audit actions it writes, or why it writes none (the "Audit log" column above). A test fails if a changing route has neither, and runs a real request for every declared action to check that the row is written.
- Written outside routes: `owner.created` and `invite.created` (command line), `tester.expired_deleted` (hourly cleanup job).
- Failed attempts are recorded too: `auth.login_failed`, `auth.login_expired`, `auth.signup_refused`, `auth.refresh_reuse_detected`.
- `ai.explanation_generated` records each time an issue's redacted data was sent to the AI provider (cached answers are not recorded).
- Rows hold ids only: actor, project, target type and id, and the IP address as an HMAC. The test checks that no API key, invite code, password or email ends up in a row. Deleting a user or project keeps their audit rows (the reference becomes empty).
- Not recorded on purpose: ingest (high volume; daily counters instead), demo sessions and triggers (anonymous, limited), routine token refresh, reads.

## Data retention

A daily job (`retention`, 02:45 UTC, `apps/api/src/retention/retention.ts`) deletes in batches of 5,000 rows, so no single statement holds long locks. Running it twice changes nothing the second time.

| Data                               | Kept for                                            | How                                                                                               |
| ---------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Events                             | The project's `retention_days`: owner 30, tester 7  | Deleted by `occurred_at`; the issue and its resolution note stay                                  |
| Event details                      | Newest 100 events per issue                         | Older events lose stack and context (`pruned = true`); message and ids stay                       |
| Demo project                       | Rebuilt every night                                 | Skipped by the retention job; the demo reset deletes and re-seeds it                              |
| Tester accounts and their projects | 7 days                                              | Hourly tester cleanup deletes the user, projects, events and counters                             |
| Refresh tokens                     | 1 day after the newest token in the sign-in expires | Whole sign-in family deleted at once, so the login time used by idle logout is never half-deleted |
| Unused invites                     | 30 days after expiry                                | Used invites stay; `auth.signup` audit rows point at them                                         |
| Usage counters                     | 35 days                                             | Only today's counters are read                                                                    |
| Audit log                          | 180 days                                            | Long enough to look back over an incident                                                         |
| Failed queue jobs                  | 7 days                                              | BullMQ `removeOnFail`; payloads are already redacted                                              |
| Demo sessions                      | Until the nightly demo reset after they expire      |                                                                                                   |

Data already sent to Google for AI explanations is outside this; testers are told to use test data only.

## Security scans (Phase 7.4, 20 December 2026)

All scans ran locally; nothing was scanned on the hosted services. Raw reports go to `.local/` (ignored by git).

| Tool                                                                                          | What it checks                                                     | Result                                                        | Action                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Semgrep 1.189 (rule packs: javascript, typescript, nodejsscan, owasp-top-ten, react, secrets) | Source code patterns                                               | 29 findings: 1 real, 28 false positives                       | CI actions pinned to commit SHAs (mutable tags were the real finding). False positives listed below                                                                     |
| Trivy (`fs`: vulnerabilities, misconfiguration, secrets)                                      | `package-lock.json`, config files, secrets in files                | 0                                                             | None                                                                                                                                                                    |
| npm audit (`--omit=dev`)                                                                      | Production dependencies                                            | 0 vulnerabilities                                             | Runs in CI on every push                                                                                                                                                |
| gitleaks                                                                                      | Secrets in files and history                                       | Only the git-ignored local `.env`                             | Pre-commit hook and CI                                                                                                                                                  |
| OWASP ZAP baseline (passive, with AJAX spider)                                                | Running web app (production build with the Vercel headers) and API | 0 fail; 3 low on the web: missing COOP, COEP and CORP headers | Added `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy` and `Cross-Origin-Resource-Policy` to `apps/web/vercel.json`; re-scan shows only informational notes |

Semgrep false positives, and why they are safe (excluded in `infra/semgrep.sh`):

- `node_nosqli_injection`: TypeORM `findOne` with values that zod has already checked as UUIDs, or with a SHA-256 hash. We use Postgres, and TypeORM sends values as parameters.
- `node_api_key`: the header name `x-api-key` and the public key prefix `tp_live_`, not secrets.
- `eval_nodejs`: `setTimeout` with a number (retry delay). There is no `eval` in the code.
- `regex_dos`: `^[A-Za-z0-9_-]{8,64}$` is anchored and bounded, with no nested repetition.
- `node_timing_attack`: the command-line owner setup compares the two passwords typed by the same person.
- `node_insecure_random_generator`: `Math.random` used for retry jitter in the SDK, not for anything secret.
- `node_password` in test files: made-up test passwords. Test files are excluded from the CI scan.
- `helmet_header_*`: informational notes that helmet is in use.

ZAP informational notes, accepted: `Cache-Control: no-store` on API responses is on purpose; browser storage holds only a hidden-hints list, a signed-in flag, the last activity time and React Router scroll positions (no tokens); a "suspicious comment" is in a library inside the bundle.

How to run the scans again (Docker, from the repo root):

- Semgrep: `docker run --rm -v "${PWD}:/src" -w /src semgrep/semgrep sh infra/semgrep.sh`
- Trivy: `docker run --rm -v "${PWD}:/src" aquasec/trivy fs --scanners vuln,misconfig,secret --skip-dirs node_modules --skip-files .env /src`
- ZAP: build the web app, run `npm run preview -w @tracepilot/web -- --host 0.0.0.0` and the API, then `docker run --rm zaproxy/zap-stable zap-baseline.py -t http://host.docker.internal:4173/ -j`

CI runs build, lint, format, typecheck, tests, npm audit, gitleaks and Semgrep on every push. Dependabot opens weekly update pull requests for npm packages and GitHub Actions.

## Logging and error responses (Phase 7.6, 20 December 2026)

What a log line may contain, and what a client sees when something fails.

| Where                                          | What is written                                                                         | What is never written                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Request log (`http/request-logger.ts`)         | request ID, method, URL, status, response time                                          | headers, cookies, bodies, API keys                                                                                   |
| Errors in logs (`logger.ts`, `serializeError`) | error type, message, stack, code, and up to 3 causes (same fields)                      | any other error field: SQL query, query values, Postgres `detail` (which holds the duplicate value), driver objects  |
| Redaction (`REDACTED_PATHS`)                   | `[redacted]`                                                                            | authorization, cookie, `x-api-key`, `set-cookie`, password, token, apiKey, inviteCode at top level or one level down |
| Worker job failures                            | job ID, attempts, error message                                                         | job data (event payloads)                                                                                            |
| Error response (`http/error-handler.ts`)       | `code`, `message`, `requestId`, and for validation only the field path and rule message | stack traces, SQL, internal messages; any unexpected error is `500 INTERNAL "Something went wrong"`                  |

Found and fixed in this review: pino's default error serializer copies every field of an error. A failed database query (TypeORM `QueryFailedError`) carries the SQL, its parameter values and the Postgres `detail`, so a duplicate-email error would have written the email and the password hash to the log. Errors are now logged through an allow-list (`serializeError`); a test checks that a database error logs its constraint name and code but none of its values.

Checked by hand against the production build: invalid JSON (400 `INVALID_JSON`), a 2 MB body (413), a wrong charset, a bad API key (401 `INVALID_API_KEY`), a wrong password (401, same message as unknown email), no session (401), unknown routes and methods (404). All responses carried only code, message and request ID; no `X-Powered-By` header; the server log had one line per request with no body or header. Query strings hold only issue filters, never keys or tokens.

## Known limits

- Login, signup and refresh rate-limit counters live in memory: they reset on restart and are not shared between instances. Acceptable with one instance. Demo limits are in Redis.
- Two refreshes sent at the same moment with the same token end the session (treated as reuse). The web app must share one refresh call.
- Per-email login limits can be used to block a known user's login for 15 minutes. Accepted for an invite-only app.
- ZAP and Trivy run by hand, not in CI. ZAP is a passive baseline scan; no active attack scan was run.
- Error messages are logged as they are. Postgres puts the bad value in a few messages (for example an invalid UUID); these are IDs, not secrets, and request inputs are validated before they reach the database.
- Issue search text appears in the request log as part of the URL.

## Checklist (from the project plan)

Matches section 11.2 and 11.3 of the plan, checked against the code on 20 December 2026.

**Accounts, sessions and access**

- [x] argon2id with documented parameters; no plaintext anywhere
- [x] Access token 15 minutes or less; algorithm pinned; issuer and audience checked
- [x] Refresh rotation with reuse detection; stored hashed; httpOnly, Secure, SameSite cookie
- [x] Signup requires a valid unused invite; login and signup rate-limited; identical error for unknown email and wrong password
- [x] Logout revokes the refresh family; tester accounts expire
- [x] Every route declares its required role; deny by default (51 routes, 8-caller matrix test)
- [x] Every project query is scoped and checked against membership or demo session
- [x] Tests: a tester cannot touch the demo project, the owner's projects or another tester's project; a demo session cannot write anything except its fixed scenarios
- [x] Creating extra accounts or keys cannot bypass global limits (all testers share one daily cap; one project and one key per tester)

**Input, output and headers**

- [x] zod validation on body, query and params; unknown fields rejected on updates
- [x] Body, field and page-size limits (512 kb body, 1 to 50 events per batch, long fields clipped, page size capped)
- [x] helmet headers; CORS limited to exact origins; `Cache-Control: no-store`
- [x] Central error handler with request ID; no internals to clients
- [x] CSP on the web app; no inline scripts
- [x] TLS everywhere; HSTS on the web host (Vercel sends `max-age=63072000; includeSubDomains; preload`, checked 20 December)

**Data**

- [x] Redaction in SDK, API, worker and before AI, with adversarial tests
- [x] Retention, per-issue cap, tester data deletion, demo reset
- [x] Keys and secrets never in logs, URLs or errors; errors logged through an allow-list (no query values)
- [ ] README lists what data is stored and redaction limits (Phase 8: the README is rewritten then)

**AI**

- [x] Untrusted-data prompts; no tools
- [x] Schema validation; citations checked
- [x] Explain limited and cached; same-project retrieval only
- [x] Plain-text rendering

**Supply chain and checks**

- [x] gitleaks in CI and pre-commit; `.env` never committed; `.env.example` maintained (a test fails if a setting is missing from it)
- [x] npm audit and Dependabot; high findings fixed or documented (0 found)
- [x] Semgrep (OSS rules) in CI. No ESLint security plugin: Semgrep's JavaScript, TypeScript, Node.js and OWASP packs cover the same ground
- [x] Trivy scan (filesystem: dependencies, config, secrets). No Docker image: Render builds the API from source with its Node runtime, so there is no image or user to scan
- [x] OWASP ZAP baseline against a local instance before Release D (it was not run before Release A)
- [x] Security review of every phase's changes (this file, updated each phase)

**Secrets in a public repository**

- [x] `.gitignore` and `.dockerignore` exist
- [x] gitleaks works locally and in CI
- [ ] GitHub secret scanning and push protection confirmed (owner checks in the repository settings; the API does not show it to us)
- [x] Built web bundle searched for secrets (gitleaks and a pattern search on `apps/web/dist`, 20 December: nothing found)
- [x] Logs checked for secrets (Phase 7.6)
