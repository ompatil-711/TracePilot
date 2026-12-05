import { z } from "zod";

export const EVENT_LEVELS = ["error", "warning", "info"] as const;
export type EventLevel = (typeof EVENT_LEVELS)[number];

export function isEventLevel(value: unknown): value is EventLevel {
  return EVENT_LEVELS.some((level) => level === value);
}

export const EVENT_LIMITS = {
  typeLength: 200,
  messageLength: 8_192,
  frames: 50,
  frameFieldLength: 500,
  labelLength: 100,
  tagCount: 20,
  tagKeyLength: 50,
  tagValueLength: 200,
  fingerprintLength: 200,
  batchSize: 50,
} as const;

const clipped = (max: number) => z.string().transform((value) => value.slice(0, max));
const label = clipped(EVENT_LIMITS.labelLength).optional();

export const stackFrameSchema = z.object({
  file: clipped(EVENT_LIMITS.frameFieldLength),
  function: clipped(EVENT_LIMITS.frameFieldLength).optional(),
  line: z.number().int().min(0).optional(),
  column: z.number().int().min(0).optional(),
  inApp: z.boolean().optional(),
});

export const eventSchema = z.object({
  eventId: z.uuid(),
  timestamp: z.iso.datetime({ offset: true }),
  level: z.enum(EVENT_LEVELS).default("error"),
  type: z
    .string()
    .min(1)
    .transform((value) => value.slice(0, EVENT_LIMITS.typeLength)),
  message: clipped(EVENT_LIMITS.messageLength).default(""),
  stack: z
    .array(stackFrameSchema)
    .default([])
    .transform((frames) => frames.slice(0, EVENT_LIMITS.frames)),
  service: label,
  environment: label,
  release: label,
  context: z.record(z.string(), z.unknown()).default({}),
  tags: z
    .record(
      z.string().max(EVENT_LIMITS.tagKeyLength),
      z.string().transform((value) => value.slice(0, EVENT_LIMITS.tagValueLength)),
    )
    .refine((tags) => Object.keys(tags).length <= EVENT_LIMITS.tagCount, {
      message: `At most ${EVENT_LIMITS.tagCount} tags`,
    })
    .default({}),
  fingerprint: z.string().min(1).max(EVENT_LIMITS.fingerprintLength).optional(),
});

export const ingestBatchSchema = z.object({
  events: z.array(eventSchema).min(1).max(EVENT_LIMITS.batchSize),
});

export type StackFrame = z.output<typeof stackFrameSchema>;
export type TraceEvent = z.output<typeof eventSchema>;
export type TraceEventInput = z.input<typeof eventSchema>;
export type IngestBatch = z.output<typeof ingestBatchSchema>;
