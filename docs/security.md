# Security

How TracePilot protects accounts, projects and the data it receives, and what is still open. Updated every phase.

Last update: Phase 5.2 (admin page), 12 December 2026.

## Threats and what stops them

| Asset         | Threat                                                  | Mitigation                                                                                                                                                                                                                      | Status   |
| ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Accounts      | Brute force, credential stuffing                        | argon2id passwords; login limited per IP and per email; same answer for unknown email and wrong password; invite-only signup                                                                                                    | Done     |
| Sessions      | Token theft, replay                                     | 15-minute access token (HS256, issuer and audience checked); refresh token in an httpOnly, SameSite=Strict cookie scoped to `/v1/auth`, Secure in production; rotation with reuse detection                                     | Done     |
| Project data  | IDOR (reading another user's project by changing an id) | Every project route checks membership and role; non-members get 404; cross-project tests                                                                                                                                        | Done     |
| API keys      | Leak                                                    | Only SHA-256 hash and prefix stored; full key shown once; revoke; header redacted in logs                                                                                                                                       | Done     |
| Invites       | Reuse, guessing                                         | 144-bit random codes, hash stored, single use, expiry, row lock during signup                                                                                                                                                   | Done     |
| Logs          | Secrets in logs                                         | pino redaction of auth, cookie and key headers and secret-named fields; request bodies not logged                                                                                                                               | Done     |
| Errors        | Leaking internals                                       | One error handler; 500s return a generic message and a request ID                                                                                                                                                               | Done     |
| Database      | SQL injection                                           | TypeORM with parameters only; no string-built SQL from user input                                                                                                                                                               | Done     |
| Ingest        | Flooding, giant payloads                                | API key required; 512 kb body limit; 1 to 50 events per batch; long fields clipped; per-key per-minute limit in Redis; daily caps per project and for all testers in Postgres; tester off switch                                | Done     |
| Stored events | Secrets and personal data                               | Redaction in the API before the queue and again in the worker (SDK in Phase 3); failed jobs deleted after 7 days                                                                                                                | Done     |
| Dashboard     | XSS via error content                                   | React escaping, strict CSP, plain-text stacks                                                                                                                                                                                   | Phase 4a |
| Demo          | Abuse, quota exhaustion                                 | Fixed scenarios only; 5 sessions per IP per hour; 10 triggers per session per 10 min; 1,000 demo events per day checked before queueing; nightly reset; `DEMO_ENABLED` off switch; demo key kept in memory and rotated at start | Done     |
| AI            | Prompt injection, data sent to Google                   | Untrusted-data prompts, validation, consent                                                                                                                                                                                     | Phase 6  |
| Supply chain  | Malicious dependency                                    | Lockfile, `npm audit`, gitleaks pre-commit; Dependabot, Semgrep, Trivy later                                                                                                                                                    | Partly   |

## Authentication

- **Passwords:** argon2id, memory 19 MiB, 2 iterations, parallelism 1 (OWASP minimum). Tester and signup passwords 10 to 128 characters; owner 12 to 128.
- **Access token:** JWT, HS256 only, 15 minutes, issuer `tracepilot-api`, audience `tracepilot-web`. Each request also reloads the user, so deleted or expired accounts are refused at once.
- **Refresh token:** 32 random bytes, 14 days, stored as SHA-256. Every refresh issues a new token and marks the old one replaced. Presenting a replaced token revokes the whole login family and writes `auth.refresh_reuse_detected` to the audit log. Logout revokes the family.
- **Keys:** one `AUTH_SECRET` (at least 32 characters) in the environment. Separate keys for JWT signing and IP hashing are derived from it with HKDF.
- **Rate limits** (in memory, per API instance): login 5 failures per email and 20 per IP in 15 minutes; signup 5 per IP per hour; refresh 60 per IP in 15 minutes. Successful logins are not counted. Answer: 429 `RATE_LIMITED`.
- **Testers:** accounts expire after 7 days; one project, one active key.

## Authorisation

- Routers mount the login check for every route they hold, so a new route is protected unless it is deliberately public. Public routes: `/health`, `/ready`, `/v1/auth/signup`, `/v1/auth/login`, `/v1/auth/refresh`, `/v1/auth/logout`.
- Project routes declare a minimum role: viewer < member < owner. Read needs viewer; rename, delete and key management need owner.
- Admin routes (`/v1/admin`) need the site owner: the router applies the login check and `requireOwner` to every route it holds. Testers get 403. Failed-job reasons are redacted and event data is never returned.
- A user who is not a member gets 404, so a project's existence is not revealed. A member with too low a role gets 403.
- Ingest will use API keys (`X-Api-Key`), checked by hash; revoked and unknown keys are refused the same way.

## Audit log

Written for: signup, login, failed login, refresh reuse, logout, project created, renamed and deleted, API key created and revoked, owner created, invite created and cancelled, switch turned on and off. IP addresses are stored only as an HMAC.

## Known limits

- Rate-limit counters live in memory: they reset on restart and are not shared between instances. Acceptable with one instance; move to Redis when the queue arrives (Phase 2).
- Two refreshes sent at the same moment with the same token end the session (treated as reuse). The web app must share one refresh call.
- Per-email login limits can be used to block a known user's login for 15 minutes. Accepted for an invite-only app.
- The ZAP scan, Semgrep, Trivy and Dependabot are not set up yet (Phase 7).

## Checklist (from the project plan)

- [x] argon2id with documented parameters; no plaintext anywhere
- [x] Access token 15 minutes or less; algorithm pinned; issuer and audience checked
- [x] Refresh rotation with reuse detection; stored hashed; httpOnly, Secure, SameSite cookie
- [x] Signup requires a valid unused invite; login and signup rate-limited; identical error for unknown email and wrong password
- [x] Logout revokes the refresh family; tester accounts expire
- [x] Every route declares its required role; deny by default
- [x] Every project query is scoped and checked against membership (demo session: Phase 3)
- [x] Tests that a tester cannot touch the demo project and a demo session cannot write
- [x] zod validation on body and params; unknown fields rejected on updates
- [x] Body size limit (field and page-size limits come with ingest and lists)
- [x] helmet headers; CORS limited to exact origins; `Cache-Control: no-store`
- [x] Central error handler with request ID; no internals to clients
- [x] Keys and secrets never in logs, URLs or errors
- [x] gitleaks in pre-commit; `.env` never committed
- [ ] gitleaks and `npm audit` in CI; Dependabot; Semgrep; Trivy; ZAP baseline
