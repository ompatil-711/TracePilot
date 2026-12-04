export const EVENT_LEVELS = ["error", "warning", "info"] as const;

export type EventLevel = (typeof EVENT_LEVELS)[number];

export function isEventLevel(value: unknown): value is EventLevel {
  return EVENT_LEVELS.some((level) => level === value);
}
