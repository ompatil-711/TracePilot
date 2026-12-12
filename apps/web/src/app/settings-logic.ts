import type { ApiKeyView } from "../lib/endpoints";

export type KeyState = "active" | "revoked";

export function keyState(key: ApiKeyView): KeyState {
  return key.revokedAt ? "revoked" : "active";
}

export function sortKeys(keys: readonly ApiKeyView[]): ApiKeyView[] {
  return [...keys].sort((a, b) => {
    const state = Number(Boolean(a.revokedAt)) - Number(Boolean(b.revokedAt));
    return state !== 0 ? state : b.createdAt.localeCompare(a.createdAt);
  });
}

export function deleteConfirmed(typed: string, projectName: string): boolean {
  return typed.trim() === projectName.trim() && projectName.trim().length > 0;
}

export function sdkSnippet(endpoint: string, service: string): string {
  const name = service
    .replace(/[^a-z0-9-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return [
    'import TracePilot from "tracepilot-node";',
    "",
    "TracePilot.init({",
    "  apiKey: process.env.TRACEPILOT_KEY,",
    `  endpoint: ${JSON.stringify(endpoint)},`,
    `  service: ${JSON.stringify(name || "my-service")},`,
    "});",
    "",
    "// after your routes",
    "app.use(TracePilot.errorHandler());",
  ].join("\n");
}

export type KeySetup = "loading" | "no-key" | "all-revoked" | "has-key";

export function keySetup(keys: readonly ApiKeyView[] | undefined): KeySetup {
  if (!keys) return "loading";
  if (keys.length === 0) return "no-key";
  return keys.some((key) => !key.revokedAt) ? "has-key" : "all-revoked";
}

export const TEST_ERROR_SNIPPET =
  'TracePilot.captureException(new Error("TracePilot test: it works"));';
