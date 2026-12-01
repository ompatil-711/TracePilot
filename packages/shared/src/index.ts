// How serious an event is. The SDK, API and worker will all use this same list.
export const EVENT_LEVELS = ["error", "warning", "info"] as const;

// A type made from the list above: "error" | "warning" | "info"
export type EventLevel = (typeof EVENT_LEVELS)[number];

// Data from outside the app can be anything, so check it before trusting it.
export function isEventLevel(value: unknown): value is EventLevel {
  return EVENT_LEVELS.some((level) => level === value);
}
