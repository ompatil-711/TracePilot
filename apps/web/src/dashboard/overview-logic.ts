import type { LevelCounts } from "../lib/endpoints";

const DAY_MS = 24 * 60 * 60 * 1000;

export const LEVELS = ["error", "warning", "info"] as const;

export function dayLabels(count: number, now: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const age = count - 1 - index;
    if (age === 0) return "Today";
    if (age === 1) return "Yesterday";
    return new Date(now - age * DAY_MS).toLocaleDateString("en-GB", { weekday: "short" });
  });
}

export function dayTotal(day: LevelCounts): number {
  return day.error + day.warning + day.info;
}

export function share(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
}

export function describeDay(label: string, day: LevelCounts): string {
  const total = dayTotal(day);
  if (total === 0) return `${label}: no events`;
  const parts = [
    day.error ? plural(day.error, "error") : null,
    day.warning ? plural(day.warning, "warning") : null,
    day.info ? `${day.info.toLocaleString("en")} info` : null,
  ].filter(Boolean);
  return `${label}: ${plural(total, "event")} (${parts.join(", ")})`;
}
