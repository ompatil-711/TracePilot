import { ApiError, NETWORK_ERROR } from "../lib/api";

export const APP_HOME = "/app";
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
export const EMAIL_MAX = 254;
export const PROJECT_NAME_MIN = 2;
export const PROJECT_NAME_MAX = 100;
export const KEY_NAME_MAX = 100;

export function safeNext(raw: string | null | undefined): string {
  if (!raw) return APP_HOME;
  if (raw !== APP_HOME && !raw.startsWith(`${APP_HOME}/`)) return APP_HOME;
  if (raw.includes("//") || raw.includes("\\")) return APP_HOME;
  return raw;
}

export function loginPath(next: string): string {
  const target = safeNext(next);
  return target === APP_HOME ? "/login" : `/login?next=${encodeURIComponent(target)}`;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function authProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === NETWORK_ERROR) return "Could not reach TracePilot. Check your connection.";
    if (error.code === "VALIDATION_ERROR") return "Please check the fields and try again.";
    if (error.code === "RATE_LIMITED")
      return "Too many attempts. Please wait a while and try again.";
    if (error.status >= 500 && error.code.startsWith("HTTP_")) {
      return "The server is still starting. Please try again in a few seconds.";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function emailProblem(email: string): string | null {
  const value = email.trim();
  if (!value) return "Enter your email.";
  if (value.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function newPasswordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

export function projectNameProblem(name: string): string | null {
  const value = name.trim();
  if (value.length < PROJECT_NAME_MIN) return `Use at least ${PROJECT_NAME_MIN} characters.`;
  if (value.length > PROJECT_NAME_MAX) return `Use at most ${PROJECT_NAME_MAX} characters.`;
  return null;
}
