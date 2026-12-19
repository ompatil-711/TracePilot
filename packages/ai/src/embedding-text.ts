import { normaliseMessage, redactString, topInAppFrames } from "@tracepilot/pipeline";
import type { StackFrame } from "@tracepilot/shared";

export const EMBED_FRAMES = 5;
export const MAX_NOTE_CHARS = 1000;
export const MAX_EMBEDDING_TEXT = 4000;

export interface EmbeddingInput {
  type: string;
  message: string;
  stack: StackFrame[];
  resolutionNote?: string | null;
}

export function embeddingText(input: EmbeddingInput): string {
  const lines = [
    `type: ${redactString(input.type).trim()}`,
    `message: ${normaliseMessage(redactString(input.message))}`,
  ];
  const frames = topInAppFrames(input.stack, EMBED_FRAMES);
  if (frames.length > 0) lines.push(`frames: ${frames.join(", ")}`);
  const note = input.resolutionNote?.trim();
  if (note) lines.push(`resolution: ${redactString(note).slice(0, MAX_NOTE_CHARS)}`);
  return lines.join("\n").slice(0, MAX_EMBEDDING_TEXT);
}
