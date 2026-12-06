import { eventSchema, type TraceEvent, type TraceEventInput } from "@tracepilot/shared";

export interface GeneratedEvent {
  scenario: string;
  event: TraceEvent;
}

export interface GenerateOptions {
  count: number;
  seed?: number;
  now?: Date;
  spreadHours?: number;
}

type Random = () => number;

interface Scenario {
  name: string;
  build: (random: Random) => Omit<TraceEventInput, "eventId" | "timestamp">;
}

const pick = <T>(random: Random, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)] as T;
const digits = (random: Random, length: number) =>
  Array.from({ length }, () => Math.floor(random() * 10)).join("");
const word = (random: Random, length: number) =>
  Array.from({ length }, () => String.fromCharCode(97 + Math.floor(random() * 26))).join("");

const frame = (file: string, fn: string, line: number) => ({
  file,
  function: fn,
  line,
  inApp: true,
});
const library = (file: string, fn: string, line: number) => ({ file, function: fn, line });

export const SCENARIOS: readonly Scenario[] = [
  {
    name: "chat-null-user",
    build: (r) => ({
      type: "TypeError",
      message: "Cannot read properties of undefined (reading 'id')",
      service: "chat-api",
      stack: [
        frame("/app/src/chat/socket.ts", "onMessage", 42),
        frame("/app/src/chat/router.ts", "route", 10),
      ],
      context: { route: `/rooms/${digits(r, 6)}/messages`, method: "POST" },
    }),
  },
  {
    name: "room-not-found",
    build: (r) => ({
      type: "NotFoundError",
      message: `No chat room 'room_${digits(r, 3)}${word(r, 3)}'`,
      service: "chat-api",
      stack: [
        frame("/app/src/rooms/service.ts", "findRoom", 88),
        frame("/app/src/rooms/routes.ts", "getRoom", 21),
      ],
    }),
  },
  {
    name: "db-timeout",
    build: (r) => ({
      type: "QueryTimeoutError",
      message: `Query read timeout after ${pick(r, ["5000", "5001", "7500", "10000"])}ms`,
      level: "error",
      service: "orders-api",
      stack: [
        frame("/app/src/orders/repository.ts", "listOrders", 130),
        library("/app/node_modules/pg/lib/client.js", "query", 520),
      ],
    }),
  },
  {
    name: "payment-declined",
    build: (r) => ({
      type: "PaymentError",
      message: `Payment ${uuidFrom(r)} declined by provider`,
      level: "warning",
      service: "checkout",
      stack: [
        frame("/app/src/checkout/pay.ts", "charge", 64),
        frame("/app/src/checkout/routes.ts", "submit", 30),
      ],
    }),
  },
  {
    name: "upstream-502",
    build: (r) => ({
      type: "AxiosError",
      message: `Request failed with status code 502 for /v2/items?page=${digits(r, 2)}`,
      service: "catalog",
      stack: [
        library("/app/node_modules/axios/lib/core/settle.js", "settle", 19),
        frame("/app/src/catalog/client.ts", "fetchItems", 51),
      ],
    }),
  },
  {
    name: "json-parse",
    build: (r) => ({
      type: "SyntaxError",
      message: `Unexpected token '<' at position ${digits(r, 4)}`,
      service: "catalog",
      stack: [frame("/app/src/catalog/parse.ts", "parseFeed", 12)],
    }),
  },
  {
    name: "redis-refused",
    build: (r) => ({
      type: "Error",
      message: `connect ECONNREFUSED 10.0.${digits(r, 1)}.${digits(r, 2)}:6379`,
      level: "error",
      service: "chat-api",
      stack: [frame("/app/src/cache/redis.ts", "connect", 18)],
    }),
  },
  {
    name: "validation",
    build: (r) => ({
      type: "ValidationError",
      message: `Field "email" is invalid for user ${digits(r, 7)}`,
      level: "info",
      service: "accounts",
      stack: [frame("/app/src/accounts/validate.ts", "checkSignup", 77)],
    }),
  },
];

function uuidFrom(random: Random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEIGHTS = [30, 18, 12, 10, 10, 8, 7, 5];

function pickScenario(random: Random): Scenario {
  const total = WEIGHTS.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  for (let i = 0; i < SCENARIOS.length; i++) {
    roll -= WEIGHTS[i] ?? 0;
    if (roll < 0) return SCENARIOS[i] as Scenario;
  }
  return SCENARIOS[0] as Scenario;
}

export function generateEvents({
  count,
  seed = 42,
  now = new Date(),
  spreadHours = 72,
}: GenerateOptions): GeneratedEvent[] {
  const random = createRandom(seed);
  const spreadMs = spreadHours * 60 * 60 * 1000;
  return Array.from({ length: count }, () => {
    const scenario = pickScenario(random);
    const timestamp = new Date(now.getTime() - Math.floor(random() * spreadMs)).toISOString();
    const event = eventSchema.parse({
      ...scenario.build(random),
      eventId: uuidFrom(random),
      timestamp,
      environment: "production",
      release: `1.${Math.floor(random() * 4)}.0`,
    });
    return { scenario: scenario.name, event };
  });
}

export function withDuplicates<T>(items: readonly T[], rate: number, seed = 7): T[] {
  const random = createRandom(seed);
  const copies = items.filter(() => random() < rate);
  return [...items, ...copies];
}
