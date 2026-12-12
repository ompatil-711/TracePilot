import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getAccessToken, refreshSession, setAccessToken } from "../lib/api";
import { authApi, type AuthSession, type Me } from "../lib/endpoints";
import { isUnauthorized } from "./auth-logic";

export const SESSION_KEY = ["session"] as const;
const SIGNED_IN_FLAG = "tracepilot.signed-in";

export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_FLAG) === "1";
  } catch {
    return false;
  }
}

function markSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_FLAG, "1");
    else localStorage.removeItem(SIGNED_IN_FLAG);
  } catch {
    return;
  }
}

function clearAccountData(queryClient: QueryClient): void {
  for (const root of ["project", "admin"]) queryClient.removeQueries({ queryKey: [root] });
}

async function fetchSession(): Promise<Me | null> {
  if (!getAccessToken() && !(await refreshSession())) return null;
  try {
    return await authApi.me();
  } catch (error) {
    if (isUnauthorized(error)) {
      setAccessToken(null);
      return null;
    }
    throw error;
  }
}

export async function loadSession(): Promise<Me | null> {
  const me = await fetchSession();
  markSignedIn(me !== null);
  return me;
}

export function useSession(enabled = true) {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: loadSession,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

async function startSession(queryClient: QueryClient, session: AuthSession): Promise<void> {
  clearAccountData(queryClient);
  setAccessToken(session.accessToken);
  await queryClient.fetchQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: 0 });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { email: string; password: string }) =>
      startSession(queryClient, await authApi.login(body)),
  });
}

export function useSignup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { inviteCode: string; email: string; password: string }) =>
      startSession(queryClient, await authApi.signup(body)),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await authApi.logout();
      } finally {
        setAccessToken(null);
        markSignedIn(false);
        clearAccountData(queryClient);
        queryClient.setQueryData(SESSION_KEY, null);
      }
    },
  });
}
