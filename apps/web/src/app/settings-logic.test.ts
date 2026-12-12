import { describe, expect, it } from "vitest";
import type { ApiKeyView } from "../lib/endpoints";
import { deleteConfirmed, keySetup, keyState, sdkSnippet, sortKeys } from "./settings-logic";

function key(id: string, createdAt: string, revokedAt: string | null = null): ApiKeyView {
  return { id, name: id, prefix: `tp_live_${id}`, lastUsedAt: null, revokedAt, createdAt };
}

describe("keys", () => {
  it("puts active keys first, newest first", () => {
    const keys = [
      key("old", "2026-12-01T00:00:00Z"),
      key("gone", "2026-12-05T00:00:00Z", "2026-12-06T00:00:00Z"),
      key("new", "2026-12-03T00:00:00Z"),
    ];
    expect(sortKeys(keys).map((k) => k.id)).toEqual(["new", "old", "gone"]);
    expect(keys[0]?.id).toBe("old");
  });

  it("reads the key state", () => {
    expect(keyState(key("a", "2026-12-01T00:00:00Z"))).toBe("active");
    expect(keyState(key("b", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"))).toBe("revoked");
  });
});

describe("deleteConfirmed", () => {
  it("needs the exact project name", () => {
    expect(deleteConfirmed("Shop API", "Shop API")).toBe(true);
    expect(deleteConfirmed(" Shop API ", "Shop API")).toBe(true);
    expect(deleteConfirmed("shop api", "Shop API")).toBe(false);
    expect(deleteConfirmed("", "")).toBe(false);
  });
});

describe("sdkSnippet", () => {
  it("reads the key from the environment, never inline", () => {
    const snippet = sdkSnippet("https://tracepilot.example", "Shop API!");
    expect(snippet).toContain("process.env.TRACEPILOT_KEY");
    expect(snippet).toContain('endpoint: "https://tracepilot.example"');
    expect(snippet).toContain('service: "shop-api"');
    expect(snippet).not.toContain("tp_live_");
  });

  it("falls back to a default service name", () => {
    expect(sdkSnippet("https://x.example", "!!!")).toContain('service: "my-service"');
  });
});

describe("keySetup", () => {
  it("reads the key situation", () => {
    expect(keySetup(undefined)).toBe("loading");
    expect(keySetup([])).toBe("no-key");
    expect(keySetup([key("a", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z")])).toBe(
      "all-revoked",
    );
    expect(
      keySetup([
        key("a", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"),
        key("b", "2026-12-03T00:00:00Z"),
      ]),
    ).toBe("has-key");
  });
});
