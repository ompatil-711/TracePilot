import express from "express";
import { pinoHttp } from "pino-http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorOf, silentLogger } from "../test/helpers.js";
import { errorHandler } from "./error-handler.js";
import { forbidden } from "./errors.js";
import { validate } from "./validate.js";

function appThatThrows(error: unknown) {
  const app = express();
  app.use(pinoHttp({ logger: silentLogger }));
  app.use(express.json());
  app.get("/boom", () => {
    throw error;
  });
  app.post("/signup", (req, res) => {
    const body = validate(z.object({ email: z.email() }), req.body);
    res.json(body);
  });
  app.use(errorHandler);
  return app;
}

describe("error handler", () => {
  it("hides the details of unexpected errors", async () => {
    const res = await request(appThatThrows(new Error("db password is hunter2"))).get("/boom");
    expect(res.status).toBe(500);
    expect(errorOf(res).code).toBe("INTERNAL");
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
  });

  it("uses the status and code of an AppError", async () => {
    const res = await request(appThatThrows(forbidden())).get("/boom");
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe("FORBIDDEN");
  });

  it("turns validation failures into 400 with the failing fields", async () => {
    const res = await request(appThatThrows(null)).post("/signup").send({ email: "not-an-email" });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe("VALIDATION_ERROR");
    expect(errorOf(res).details?.[0]?.path).toBe("email");
  });

  it("passes valid input through", async () => {
    const res = await request(appThatThrows(null))
      .post("/signup")
      .send({ email: "om@example.com" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ email: "om@example.com" });
  });
});
