import { createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import argon2, { type HashOptions } from "argon2";

const ARGON2_OPTIONS: HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

export async function spendPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomToken());
  await verifyPassword(await dummyHash, password);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export interface AuthKeys {
  jwtKey: Uint8Array;
  ipKey: Buffer;
}

export function deriveKeys(secret: string): AuthKeys {
  const derive = (purpose: string) =>
    Buffer.from(hkdfSync("sha256", secret, "tracepilot", purpose, 32));
  return { jwtKey: new Uint8Array(derive("jwt")), ipKey: derive("ip-hash") };
}

export function hashIp(ipKey: Buffer, ip: string | undefined): string | null {
  return ip ? createHmac("sha256", ipKey).update(ip).digest("hex") : null;
}
