import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv(process.env);

const server = createApp().listen(env.PORT, (error) => {
  if (error) {
    console.error(`Could not start the API: ${error.message}`);
    process.exit(1);
  }
  console.log(`API listening on http://localhost:${env.PORT}`);
});

// Hosts send SIGTERM before stopping the app: finish open requests, then exit.
function shutdown() {
  server.close(() => process.exit(0));
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
