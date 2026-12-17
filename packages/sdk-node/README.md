# tracepilot-node

Send errors from a Node.js app to [TracePilot](https://tracepilot-tan.vercel.app), a small error tracker that groups repeated errors into issues.

- Redacts emails, bearer tokens, and fields such as `password`, `token`, `cookie` or `card_number` **before** anything leaves your app
- Batches events (20 at a time, or every 2 seconds) and retries with backoff when the server is busy or waking up
- Never throws into your code and never blocks a request; if TracePilot is down, events are dropped after a short retry window
- Express error handler included

TracePilot is a portfolio project. Accounts are invite-only, so you need an invite code and an API key from the TracePilot dashboard. Send test data only.

## Install

```sh
npm install tracepilot-node
```

Node.js 20 or newer.

## Set up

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

Keep the key in an environment variable. Never commit it.

## Send a test error

```js
TracePilot.captureException(new Error("TracePilot test: it works"));
```

It shows up as an issue in your project within a few seconds.

## API

| Call                                                   | What it does                                                    |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| `TracePilot.init(options)`                             | Starts the client. Call once, before your routes.               |
| `TracePilot.captureException(error, context?)`         | Queues an error. Returns the event id.                          |
| `TracePilot.captureMessage(message, level?, context?)` | Queues a message (`"error"`, `"warning"` or `"info"`).          |
| `TracePilot.errorHandler()`                            | Express error middleware. Reports the error, then passes it on. |
| `TracePilot.flush(timeoutMs?)`                         | Sends what is queued. Use before a short script exits.          |
| `TracePilot.close(timeoutMs?)`                         | Flushes and stops the client.                                   |

`context` can hold `route`, `userId` (hashed before sending), `tags`, `extra`, `level` and a custom `fingerprint` for grouping.

## Options

| Option                              | Default       | Meaning                                                              |
| ----------------------------------- | ------------- | -------------------------------------------------------------------- |
| `apiKey`                            | none          | Your project's API key. Without it, nothing is sent.                 |
| `endpoint`                          | required      | The TracePilot address.                                              |
| `service`, `environment`, `release` | none          | Labels shown on each event.                                          |
| `enabled`                           | `true`        | Turn sending off, for example in tests.                              |
| `redact`                            | `true`        | Redact before sending.                                               |
| `beforeSend`                        | none          | Change an event, or return `null` to drop it.                        |
| `globalHandlers`                    | `false`       | Also report uncaught exceptions and unhandled rejections, then exit. |
| `maxBufferSize`                     | `100`         | Events kept in memory; extra ones are dropped and counted.           |
| `batchSize` / `flushIntervalMs`     | `20` / `2000` | When a batch is sent.                                                |
| `timeoutMs`                         | `5000`        | Per request.                                                         |
| `retryWindowMs`                     | `120000`      | How long to keep retrying a batch.                                   |
| `debug`                             | `false`       | Log what the client does.                                            |

## Licence

MIT
