import { defineConfig } from "@playwright/test";
import { DEMO_STATE } from "./e2e/paths";

const remote = process.env.E2E_BASE_URL;
const baseURL = remote ?? "http://localhost:5173";

export default defineConfig({
  testDir: "e2e",
  timeout: 4 * 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    channel: "msedge",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /\.setup\.ts$/ },
    {
      name: "e2e",
      testMatch: /\.spec\.ts$/,
      dependencies: ["setup"],
      use: { storageState: DEMO_STATE },
    },
  ],
  webServer: remote
    ? undefined
    : {
        command: "npm run dev",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
