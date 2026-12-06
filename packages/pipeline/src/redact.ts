import type { TraceEvent } from "@tracepilot/shared";

export const REDACTED = "[REDACTED]";
const MAX_DEPTH = 8;

const SECRET_KEY =
  /pass(word|wd|phrase)?|pwd|secret|token|auth(orization)?|cookie|api[-_]?key|session[-_]?id|credential|private[-_]?key|card[-_]?number|cvv|ssn/i;

const PATTERNS: RegExp[] = [
  /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi,
  /\bBasic\s+[A-Za-z0-9+/]{8,}=*/g,
  /\btp_live_[A-Za-z0-9_-]{20,}/g,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /(?<![\w+])\+\d{1,3}[\s-]?\d{2,5}[\s-]?\d{3,5}[\s-]?\d{3,5}(?!\d)/g,
  /(?<![\w.])[6-9]\d{9}(?![\w.])/g,
  /((?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*)[^\s&,;"']+/gi,
];

const CARD_LIKE = /(?<![\w-])(?:\d[ -]?){12,18}\d(?![\w-])/g;

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = digits.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function redactString(input: string): string {
  let output = input;
  for (const pattern of PATTERNS) {
    output = output.replace(pattern, (match: string, prefix?: unknown) =>
      typeof prefix === "string" && match.startsWith(prefix) && prefix.length < match.length
        ? `${prefix}${REDACTED}`
        : REDACTED,
    );
  }
  return output.replace(CARD_LIKE, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 13 && passesLuhn(digits) ? REDACTED : match;
  });
}

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key);
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));

  const result: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    result[key] = isSecretKey(key) ? REDACTED : redactValue(inner, depth + 1);
  }
  return result;
}

export function redactEvent(event: TraceEvent): TraceEvent {
  return {
    ...event,
    type: redactString(event.type),
    message: redactString(event.message),
    stack: event.stack.map((frame) => ({
      ...frame,
      file: redactString(frame.file),
      ...(frame.function === undefined ? {} : { function: redactString(frame.function) }),
    })),
    context: redactValue(event.context) as Record<string, unknown>,
    tags: Object.fromEntries(
      Object.entries(event.tags).map(([key, tag]) => [
        key,
        isSecretKey(key) ? REDACTED : redactString(tag),
      ]),
    ),
  };
}
