export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const NETWORK_ERROR = "NETWORK_ERROR";

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

interface ErrorBody {
  error?: { code?: unknown; message?: unknown; requestId?: unknown };
}

type Fetch = typeof fetch;

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: ErrorBody;
  try {
    body = (await res.json()) as ErrorBody;
  } catch {
    body = {};
  }
  const error = body.error ?? {};
  return new ApiError(
    res.status,
    typeof error.code === "string" ? error.code : `HTTP_${res.status}`,
    typeof error.message === "string" ? error.message : "Something went wrong",
    typeof error.requestId === "string" ? error.requestId : undefined,
  );
}

async function send(fetcher: Fetch, path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  try {
    return await fetcher(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, NETWORK_ERROR, "Could not reach TracePilot. Check your connection.");
  }
}

export function refreshSession(fetcher: Fetch = fetch): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await send(fetcher, "/v1/auth/refresh", { method: "POST" });
      if (!res.ok) {
        setAccessToken(null);
        return false;
      }
      const body = (await res.json()) as { accessToken?: unknown };
      setAccessToken(typeof body.accessToken === "string" ? body.accessToken : null);
      return accessToken !== null;
    } catch {
      setAccessToken(null);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  fetcher: Fetch = fetch,
): Promise<T> {
  let res = await send(fetcher, path, options);
  if (res.status === 401 && options.auth && (await refreshSession(fetcher))) {
    res = await send(fetcher, path, options);
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
