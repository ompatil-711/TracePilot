import type { StackFrame } from "../lib/endpoints";

export type FrameGroup =
  | { kind: "app"; frame: StackFrame; index: number }
  | { kind: "hidden"; frames: StackFrame[]; start: number };

export function groupFrames(frames: readonly StackFrame[]): FrameGroup[] {
  const groups: FrameGroup[] = [];
  frames.forEach((frame, index) => {
    if (frame.inApp === true) {
      groups.push({ kind: "app", frame, index });
      return;
    }
    const last = groups.at(-1);
    if (last?.kind === "hidden") last.frames.push(frame);
    else groups.push({ kind: "hidden", frames: [frame], start: index });
  });
  return groups;
}

export function firstAppFrame(frames: readonly StackFrame[]): number {
  return frames.findIndex((frame) => frame.inApp === true);
}

export function shortPath(file: string): string {
  if (!file.includes("/") && !file.includes("\\")) return file;
  if (file.startsWith("node:")) return file;
  const parts = file.split(/[\\/]+/).filter(Boolean);
  return parts.slice(-2).join("/");
}

export function location(frame: StackFrame): string {
  let text = shortPath(frame.file);
  if (frame.line !== undefined) text += `:${frame.line}`;
  if (frame.line !== undefined && frame.column !== undefined) text += `:${frame.column}`;
  return text;
}

export const REDACTED = "[REDACTED]";

export type TextPart = { redacted: false; text: string } | { redacted: true };

export function splitRedacted(text: string): TextPart[] {
  const parts: TextPart[] = [];
  text.split(REDACTED).forEach((piece, index) => {
    if (index > 0) parts.push({ redacted: true });
    if (piece) parts.push({ redacted: false, text: piece });
  });
  return parts;
}

export function countRedacted(value: unknown): number {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text ? text.split(REDACTED).length - 1 : 0;
}

export function pretty(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
