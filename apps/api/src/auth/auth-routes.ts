import { Router, type CookieOptions, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthLimits } from "../http/rate-limits.js";
import { AppError } from "../http/errors.js";
import { validate } from "../http/validate.js";
import type { AuthService, RequestMeta, Session } from "./auth-service.js";

export const REFRESH_COOKIE = "tp_rt";

const email = z.email().max(254).trim().toLowerCase();

const signupSchema = z.object({
  inviteCode: z.string().trim().min(8).max(128),
  email,
  password: z.string().min(10).max(128),
});

const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

function metaOf(req: Request): RequestMeta {
  return { ip: req.ip, userAgent: req.get("user-agent") };
}

export function authRouter(
  service: AuthService,
  secureCookies: boolean,
  limits: AuthLimits,
  signupOpen: () => Promise<boolean>,
): Router {
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: "/v1/auth",
  };

  function sendSession(res: Response, session: Session, status = 200) {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...cookieOptions,
      expires: session.refreshExpiresAt,
    });
    res.status(status).json({
      accessToken: session.accessToken,
      tokenType: "Bearer",
      expiresIn: session.expiresIn,
      user: session.user,
    });
  }

  function refreshTokenOf(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE];
    return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : undefined;
  }

  router.post("/signup", limits.signup, async (req, res) => {
    const body = validate(signupSchema, req.body);
    if (!(await signupOpen())) {
      throw new AppError(503, "SIGNUP_PAUSED", "Signup is switched off for now");
    }
    sendSession(res, await service.signup(body, metaOf(req)), 201);
  });

  router.post("/login", ...limits.login, async (req, res) => {
    const body = validate(loginSchema, req.body);
    sendSession(res, await service.login(body, metaOf(req)));
  });

  router.post("/refresh", limits.refresh, async (req, res) => {
    const token = refreshTokenOf(req);
    if (!token) {
      res.clearCookie(REFRESH_COOKIE, cookieOptions);
      res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "Please log in", requestId: req.id },
      });
      return;
    }
    try {
      sendSession(res, await service.refresh(token, metaOf(req)));
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, cookieOptions);
      throw error;
    }
  });

  router.post("/logout", async (req, res) => {
    await service.logout(refreshTokenOf(req));
    res.clearCookie(REFRESH_COOKIE, cookieOptions);
    res.status(204).end();
  });

  return router;
}
