import { createHash } from "node:crypto";
import type { StackFrame, TraceEvent } from "@tracepilot/shared";
import { normaliseFilePath, normaliseMessage, normaliseRoute } from "./normalise.js";

export const FINGERPRINT_FRAMES = 3;

export function isInAppFrame(frame: StackFrame): boolean {
  if (frame.inApp === false) return false;
  const file = frame.file.replace(/\\/g, "/");
  return !file.includes("/node_modules/") && !file.startsWith("node:") && file !== "<anonymous>";
}

export function topInAppFrames(stack: StackFrame[], count = FINGERPRINT_FRAMES): string[] {
  return stack
    .filter(isInAppFrame)
    .slice(0, count)
    .map((frame) => `${normaliseFilePath(frame.file)}#${frame.function ?? "?"}`);
}

function routeOf(event: TraceEvent): string {
  const route = event.context.route;
  return typeof route === "string" ? normaliseRoute(route) : "";
}

export function fingerprintParts(event: TraceEvent): string[] {
  if (event.fingerprint) return ["custom", event.fingerprint];
  const frames = topInAppFrames(event.stack);
  const message = normaliseMessage(event.message);
  return frames.length > 0
    ? ["stack", event.type, message, frames.join(">")]
    : ["route", event.type, message, routeOf(event)];
}

export function fingerprint(projectId: string, event: TraceEvent): string {
  return createHash("sha256")
    .update([projectId, ...fingerprintParts(event)].join("\u0000"))
    .digest("hex");
}
