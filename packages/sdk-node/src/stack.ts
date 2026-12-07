import type { StackFrame } from "@tracepilot/shared";

const WITH_FUNCTION = /^\s*at (?:async )?(.+?) \((.+?):(\d+):(\d+)\)$/;
const WITHOUT_FUNCTION = /^\s*at (?:async )?(.+?):(\d+):(\d+)$/;
const MAX_FRAMES = 50;

function isInApp(file: string): boolean {
  const clean = file.replace(/\\/g, "/");
  return !clean.includes("/node_modules/") && !clean.startsWith("node:");
}

function cleanFile(file: string): string {
  return file.replace(/^file:\/\//, "");
}

export function parseStack(stack: string | undefined): StackFrame[] {
  if (!stack) return [];
  const frames: StackFrame[] = [];
  for (const line of stack.split("\n")) {
    if (frames.length >= MAX_FRAMES) break;
    const named = WITH_FUNCTION.exec(line);
    if (named) {
      const [, fn, file, row, col] = named;
      if (!file) continue;
      const path = cleanFile(file);
      frames.push({
        file: path,
        function: fn,
        line: Number(row),
        column: Number(col),
        inApp: isInApp(path),
      });
      continue;
    }
    const bare = WITHOUT_FUNCTION.exec(line);
    if (bare) {
      const [, file, row, col] = bare;
      if (!file) continue;
      const path = cleanFile(file);
      frames.push({ file: path, line: Number(row), column: Number(col), inApp: isInApp(path) });
    }
  }
  return frames;
}
