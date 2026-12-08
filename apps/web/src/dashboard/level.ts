const LEVEL_DOT = {
  error: "bg-signal",
  warning: "bg-warn",
  info: "bg-ink-soft",
} as const;

export function levelDot(level: string): string {
  return level in LEVEL_DOT ? LEVEL_DOT[level as keyof typeof LEVEL_DOT] : "bg-ink-soft";
}

export const STATUS_CLASS = {
  open: "border-signal/40 bg-signal-wash text-signal",
  resolved: "border-ok/40 bg-ok-wash text-ok",
  ignored: "border-rule-strong text-ink-soft",
} as const;
