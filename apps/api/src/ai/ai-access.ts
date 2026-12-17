import type { User } from "../db/entities/user.js";
import { AppError } from "../http/errors.js";

export const AI_STATUSES = ["available", "needs_consent", "not_allowed", "switched_off"] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

export type AiUser = Pick<User, "role" | "aiAllowed" | "aiConsentAt">;

export function aiStatus(user: AiUser, testerAiOn: boolean): AiStatus {
  if (user.role === "owner") return "available";
  if (!testerAiOn) return "switched_off";
  if (!user.aiAllowed) return "not_allowed";
  if (!user.aiConsentAt) return "needs_consent";
  return "available";
}

const REFUSALS: Record<Exclude<AiStatus, "available">, [string, string]> = {
  switched_off: ["AI_SWITCHED_OFF", "Live AI is switched off for testers right now"],
  not_allowed: ["AI_NOT_ALLOWED", "Live AI is not available for this account"],
  needs_consent: ["AI_CONSENT_REQUIRED", "Confirm the live AI terms before using it"],
};

export function assertAiAvailable(user: AiUser, testerAiOn: boolean): void {
  const status = aiStatus(user, testerAiOn);
  if (status === "available") return;
  const [code, message] = REFUSALS[status];
  throw new AppError(403, code, message);
}
