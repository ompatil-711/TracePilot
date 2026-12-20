import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:4000";
const proxyTo = { target: apiTarget, changeOrigin: true };
const proxy = { "/v1": proxyTo, "/health": proxyTo, "/ready": proxyTo };

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}
const vercel = JSON.parse(
  readFileSync(new URL("./vercel.json", import.meta.url), "utf8"),
) as VercelConfig;
const productionHeaders = Object.fromEntries(
  (vercel.headers.find((rule) => rule.source === "/(.*)")?.headers ?? []).map((header) => [
    header.key,
    header.value,
  ]),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    port: 4173,
    allowedHosts: ["host.docker.internal"],
    proxy,
    headers: productionHeaders,
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
  },
});
