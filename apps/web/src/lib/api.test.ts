import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, getAccessToken, NETWORK_ERROR, setAccessToken } from "./api";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  setAccessToken(null);
});

describe("apiRequest", () => {
  it("sends JSON on the same origin and returns the body", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(200, { ok: true }));
    const result = await apiRequest<{ ok: boolean }>(
      "/v1/things",
      { method: "POST", body: { a: 1 } },
      fetcher,
    );
    expect(result).toEqual({ ok: true });
    const [path, init] = fetcher.mock.calls[0] ?? [];
    expect(path).toBe("/v1/things");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.body).toBe('{"a":1}');
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("turns the API error body into an ApiError", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        json(429, { error: { code: "RATE_LIMITED", message: "Slow down", requestId: "r-1" } }),
      );
    const error = await apiRequest("/v1/x", {}, fetcher).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, code: "RATE_LIMITED", requestId: "r-1" });
  });

  it("copes with an error that has no JSON body", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("<html>", { status: 502 }));
    await expect(apiRequest("/v1/x", {}, fetcher)).rejects.toMatchObject({
      status: 502,
      code: "HTTP_502",
    });
  });

  it("reports a network failure in plain words", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(apiRequest("/v1/x", {}, fetcher)).rejects.toMatchObject({
      code: NETWORK_ERROR,
      status: 0,
    });
  });

  it("returns undefined for 204", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiRequest("/v1/x", { method: "DELETE" }, fetcher)).resolves.toBeUndefined();
  });
});

describe("access token and silent refresh", () => {
  it("adds the token only to signed-in requests", async () => {
    setAccessToken("token-1");
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(json(200, {})));
    await apiRequest("/v1/me", { auth: true }, fetcher);
    await apiRequest("/v1/demo/scenarios", {}, fetcher);
    const headers = fetcher.mock.calls.map(
      ([, init]) => (init?.headers as Record<string, string>).Authorization,
    );
    expect(headers).toEqual(["Bearer token-1", undefined]);
  });

  it("refreshes once on 401 and retries with the new token", async () => {
    setAccessToken("old");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(401, { error: { code: "UNAUTHORIZED" } }))
      .mockResolvedValueOnce(json(200, { accessToken: "new" }))
      .mockResolvedValueOnce(json(200, { me: true }));
    await expect(apiRequest("/v1/me", { auth: true }, fetcher)).resolves.toEqual({ me: true });
    expect(getAccessToken()).toBe("new");
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      "/v1/me",
      "/v1/auth/refresh",
      "/v1/me",
    ]);
  });

  it("gives up when the refresh fails", async () => {
    setAccessToken("old");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(401, { error: { code: "UNAUTHORIZED" } }))
      .mockResolvedValueOnce(json(401, { error: { code: "UNAUTHORIZED" } }));
    await expect(apiRequest("/v1/me", { auth: true }, fetcher)).rejects.toMatchObject({
      status: 401,
    });
    expect(getAccessToken()).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("shares one refresh between requests that fail together", async () => {
    setAccessToken("old");
    const fetcher = vi.fn<typeof fetch>((path) => {
      if (path === "/v1/auth/refresh") return Promise.resolve(json(200, { accessToken: "new" }));
      return Promise.resolve(
        getAccessToken() === "new" ? json(200, {}) : json(401, { error: { code: "UNAUTHORIZED" } }),
      );
    });
    await Promise.all([
      apiRequest("/v1/a", { auth: true }, fetcher),
      apiRequest("/v1/b", { auth: true }, fetcher),
    ]);
    const refreshes = fetcher.mock.calls.filter(([path]) => path === "/v1/auth/refresh");
    expect(refreshes).toHaveLength(1);
  });

  it("does not try to refresh for demo or public requests", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json(401, { error: { code: "DEMO_SESSION_REQUIRED" } }));
    await expect(apiRequest("/v1/demo/issues", {}, fetcher)).rejects.toMatchObject({
      code: "DEMO_SESSION_REQUIRED",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
