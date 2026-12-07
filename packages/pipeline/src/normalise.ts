const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ISO_TIME = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const HEX_PREFIXED = /\b0x[0-9a-f]+\b/gi;
const LONG_HEX = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b/gi;
const LONG_NUMBER = /(?<![A-Za-z0-9_])\d{4,}(?!\d)/g;
const PREFIXED_ID = /\b([A-Za-z]{2,20}[_-])\d{4,}\b/g;
const QUERY_VALUE = /([?&][^=\s&#?]+=)[^&\s#]*/g;
const QUOTED = /(['"`])([^'"`\n]{1,200})\1/g;
const ID_LIKE = /^(?:\d+|[0-9a-f-]{8,}|(?=.*\d)[A-Za-z0-9_-]{6,})$/i;
const PLACEHOLDER = /^<[a-z]+>$/;

export const MAX_NORMALISED_LENGTH = 500;

export function normaliseMessage(message: string): string {
  const replaced = message
    .replace(UUID, "<uuid>")
    .replace(EMAIL, "<email>")
    .replace(ISO_TIME, "<time>")
    .replace(IPV4, "<ip>")
    .replace(QUERY_VALUE, "$1<val>")
    .replace(HEX_PREFIXED, "<hex>")
    .replace(LONG_HEX, "<hex>")
    .replace(QUOTED, (match: string, quote: string, inner: string) =>
      ID_LIKE.test(inner) && !PLACEHOLDER.test(inner) ? `${quote}<id>${quote}` : match,
    )
    .replace(PREFIXED_ID, "$1<num>")
    .replace(LONG_NUMBER, "<num>");

  return replaced.replace(/\s+/g, " ").trim().slice(0, MAX_NORMALISED_LENGTH);
}

const PATH_ID_SEGMENT =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{12,}|(?=.*\d)[A-Za-z0-9_-]{10,})$/i;

export function normaliseRoute(route: string): string {
  const path = route.split(/[?#]/)[0] ?? "";
  return path
    .split("/")
    .map((segment) => (PATH_ID_SEGMENT.test(segment) ? ":id" : segment))
    .join("/")
    .slice(0, 200);
}

export function normaliseFilePath(file: string): string {
  const clean = file
    .replace(/^file:\/\//, "")
    .replace(/\\/g, "/")
    .replace(/[?#].*$/, "")
    .replace(/:\d+(?::\d+)?$/, "");
  const srcIndex = clean.lastIndexOf("/src/");
  if (srcIndex >= 0) return clean.slice(srcIndex + 1);
  return clean.split("/").filter(Boolean).slice(-3).join("/");
}
