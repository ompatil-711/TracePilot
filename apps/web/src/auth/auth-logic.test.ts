import { describe, expect, it } from "vitest";
import { ApiError, NETWORK_ERROR } from "../lib/api";
import {
  authProblem,
  emailProblem,
  isUnauthorized,
  loginPath,
  newPasswordProblem,
  projectNameProblem,
  safeNext,
} from "./auth-logic";

describe("safeNext", () => {
  it.each([
    [null, "/app"],
    ["", "/app"],
    ["/app", "/app"],
    ["/app/projects/abc/issues", "/app/projects/abc/issues"],
    ["/app/projects/abc?status=all", "/app/projects/abc?status=all"],
    ["/apple", "/app"],
    ["/demo", "/app"],
    ["https://evil.example/app", "/app"],
    ["//evil.example/app", "/app"],
    ["/app//evil.example", "/app"],
    ["/app/\\evil.example", "/app"],
  ])("%s -> %s", (raw, expected) => {
    expect(safeNext(raw)).toBe(expected);
  });
});

describe("loginPath", () => {
  it("keeps a safe next path and drops the default", () => {
    expect(loginPath("/app")).toBe("/login");
    expect(loginPath("/app/projects/p1")).toBe("/login?next=%2Fapp%2Fprojects%2Fp1");
    expect(loginPath("//evil.example")).toBe("/login");
  });
});

describe("authProblem", () => {
  it("maps known codes and keeps server messages", () => {
    expect(authProblem(new ApiError(0, NETWORK_ERROR, "x"))).toMatch(/could not reach/i);
    expect(authProblem(new ApiError(400, "VALIDATION_ERROR", "x"))).toMatch(/check the fields/i);
    expect(authProblem(new ApiError(429, "RATE_LIMITED", "x"))).toMatch(/too many attempts/i);
    expect(
      authProblem(new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect")),
    ).toBe("Email or password is incorrect");
    expect(authProblem(new ApiError(502, "HTTP_502", "Something went wrong"))).toMatch(
      /still starting/i,
    );
    expect(authProblem(new ApiError(500, "INTERNAL", "Internal error"))).toBe("Internal error");
    expect(authProblem(new Error("boom"))).toMatch(/something went wrong/i);
  });

  it("spots a 401", () => {
    expect(isUnauthorized(new ApiError(401, "UNAUTHORIZED", "x"))).toBe(true);
    expect(isUnauthorized(new ApiError(403, "FORBIDDEN", "x"))).toBe(false);
    expect(isUnauthorized(new Error("x"))).toBe(false);
  });
});

describe("field checks", () => {
  it("checks emails", () => {
    expect(emailProblem("")).toMatch(/enter your email/i);
    expect(emailProblem("not-an-email")).toMatch(/valid email/i);
    expect(emailProblem(" dev@example.com ")).toBeNull();
  });

  it("checks new passwords", () => {
    expect(newPasswordProblem("short")).toMatch(/at least 10/);
    expect(newPasswordProblem("x".repeat(129))).toMatch(/at most 128/);
    expect(newPasswordProblem("long enough pass")).toBeNull();
  });

  it("checks project names", () => {
    expect(projectNameProblem(" a ")).toMatch(/at least 2/);
    expect(projectNameProblem("x".repeat(101))).toMatch(/at most 100/);
    expect(projectNameProblem("Shop API")).toBeNull();
  });
});
