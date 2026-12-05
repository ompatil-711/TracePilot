import { eventSchema, type TraceEvent, type TraceEventInput } from "@tracepilot/shared";

const APP_STACK: TraceEventInput["stack"] = [
  { file: "/app/src/chat/socket.ts", function: "onMessage", line: 42, column: 17, inApp: true },
  { file: "/app/src/chat/router.ts", function: "route", line: 10, inApp: true },
  { file: "/app/node_modules/ws/lib/websocket.js", function: "emit", line: 300 },
];

export function makeEvent(overrides: Partial<TraceEventInput> = {}): TraceEvent {
  return eventSchema.parse({
    eventId: "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
    timestamp: "2026-12-05T10:00:00Z",
    type: "TypeError",
    message: "Cannot read properties of undefined (reading 'id')",
    stack: APP_STACK,
    ...overrides,
  });
}

export { APP_STACK };
