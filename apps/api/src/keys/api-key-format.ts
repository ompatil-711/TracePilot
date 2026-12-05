import { randomBytes } from "node:crypto";
import { sha256Hex } from "../auth/crypto.js";

export const API_KEY_PREFIX = "tp_live_";
const SHAPE = /^tp_live_[A-Za-z0-9_-]{43}$/;

export interface NewApiKey {
  key: string;
  prefix: string;
  hash: string;
}

export function generateApiKey(): NewApiKey {
  const key = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, API_KEY_PREFIX.length + 6), hash: sha256Hex(key) };
}

export function looksLikeApiKey(value: unknown): value is string {
  return typeof value === "string" && SHAPE.test(value);
}
