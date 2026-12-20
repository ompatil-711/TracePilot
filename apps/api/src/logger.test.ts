import { Writable } from "node:stream";
import { pino } from "pino";
import { QueryFailedError } from "typeorm";
import { describe, expect, it } from "vitest";
import { loggerOptions, serializeError } from "./logger.js";

function capture() {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { logger: pino(loggerOptions({ LOG_LEVEL: "info" }), sink), output: () => lines.join("") };
}

function duplicateEmailError() {
  const driverError = Object.assign(
    new Error('duplicate key value violates unique constraint "users_email_key"'),
    { detail: "Key (email)=(someone@example.com) already exists.", code: "23505" },
  );
  return new QueryFailedError(
    "INSERT INTO users(email, password_hash) VALUES ($1, $2)",
    ["someone@example.com", "argon2-hash-value"],
    driverError,
  );
}

describe("logger redaction", () => {
  it("never writes secrets", () => {
    const { logger, output } = capture();
    logger.info({
      req: {
        headers: { authorization: "Bearer abc.def", cookie: "rt=secret", "x-api-key": "tp_live_x" },
      },
      body: { password: "hunter2", apiKey: "tp_live_y" },
    });
    for (const secret of ["abc.def", "rt=secret", "tp_live_x", "hunter2", "tp_live_y"]) {
      expect(output()).not.toContain(secret);
    }
  });

  it("logs a database error without its query values or detail", () => {
    const { logger, output } = capture();
    logger.error({ err: duplicateEmailError() }, "Unexpected error");
    const line = output();
    expect(line).toContain("users_email_key");
    expect(line).toContain('"code":"23505"');
    for (const value of ["someone@example.com", "argon2-hash-value", "password_hash"]) {
      expect(line).not.toContain(value);
    }
  });
});

describe("serializeError", () => {
  it("keeps only type, message, stack, code and cause", () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    const error = Object.assign(new Error("Could not save", { cause }), { secret: "s3cr3t" });
    const logged = serializeError(error);
    expect(Object.keys(logged).sort()).toEqual(["cause", "message", "stack", "type"]);
    expect(logged.cause).toMatchObject({ type: "Error", code: "ECONNREFUSED" });
    expect(JSON.stringify(logged)).not.toContain("s3cr3t");
  });

  it("handles things that are not errors and stops at a cause loop", () => {
    expect(serializeError("boom")).toEqual({ type: "string", message: "boom" });
    expect(serializeError({ password: "x" })).toEqual({
      type: "object",
      message: "Non-error thrown",
    });
    const loop = new Error("loop");
    loop.cause = loop;
    expect(JSON.stringify(serializeError(loop))).toBeDefined();
  });
});
