import type { TraceEvent } from "@tracepilot/shared";
import { isInAppFrame } from "./fingerprint.js";
import { normaliseFilePath } from "./normalise.js";

export const TITLE_LENGTH = 200;

export function issueTitle(event: TraceEvent): string {
  const firstLine = event.message.split("\n")[0]?.trim() ?? "";
  const title = firstLine ? `${event.type}: ${firstLine}` : event.type;
  return title.slice(0, TITLE_LENGTH);
}

export function culprit(event: TraceEvent): string | null {
  const frame = event.stack.find(isInAppFrame) ?? event.stack[0];
  if (!frame) return null;
  const where = normaliseFilePath(frame.file);
  return (frame.function ? `${frame.function} (${where})` : where).slice(0, 300);
}
