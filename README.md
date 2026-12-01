# TracePilot

Error monitoring and incident investigation for Node.js apps.

> **Status: early development.** The project setup is in place. The product features below are
> planned and **not built yet**. There is no live demo yet.

## The problem

A running app writes many error lines. The same bug can appear hundreds of times, real problems get
lost in the noise, and each investigation often starts from zero.

## What TracePilot is planned to do

- Collect errors from Node.js apps through a small SDK.
- Remove sensitive data before events are queued and stored (best effort).
- Group repeats of the same bug into one issue.
- Process events through a queue, so that resending an event does not count it twice.
- Show issues on a web dashboard, with a guided demo.
- Later, explain an issue using similar past issues and their fixes, with citations.

## Planned architecture

```text
App + SDK -> API -> queue -> worker -> PostgreSQL -> dashboard
```

Planned stack: TypeScript, Node.js with Express, PostgreSQL with pgvector, Redis with BullMQ,
React, and Gemini for the AI features.

## What exists today

- A monorepo using npm workspaces.
- Strict TypeScript settings and a first shared package.
- ESLint and Prettier.
- A pre-commit hook that runs a Gitleaks secret scan, lint and a format check.

## Run what exists

You need Node.js 22.19.0 or later, npm and Git.

```sh
npm install
npm run typecheck
npm run lint
npm run format:check
npm run build
```

There is no app or server to start yet.

## Set up the commit checks (for contributors)

1. Install [Gitleaks](https://github.com/gitleaks/gitleaks) and compare your download with the
   published checksums.
2. Turn on the hooks in your copy of the repository:

   ```sh
   git config core.hooksPath .githooks
   ```

3. If `gitleaks` is not on your `PATH`, tell the hook where it is:

   ```sh
   git config tracepilot.gitleaks "/path/to/gitleaks"
   ```

The hook blocks the commit if Gitleaks cannot be found. No scanner catches every secret, so keep
real values in `.env`, which Git ignores. `.env.example` shows setting names with placeholder values.

## License

[MIT](LICENSE)
