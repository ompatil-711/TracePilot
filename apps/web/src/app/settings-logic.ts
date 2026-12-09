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
