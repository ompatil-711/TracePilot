import type { RequestHandler } from "express";
import { authOf } from "../auth/require-auth.js";
import { forbidden } from "../http/errors.js";

export const requireOwner: RequestHandler = (req, _res, next) => {
  if (authOf(req).user.role !== "owner") throw forbidden();
  next();
};
