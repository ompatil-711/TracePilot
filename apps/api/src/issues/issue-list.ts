import { z } from "zod";
import { AppError } from "../http/errors.js";

export const ISSUE_SORTS = ["last_seen", "first_seen", "events"] as const;
export type IssueSort = (typeof ISSUE_SORTS)[number];

export const TREND_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ListCursor {
  sort: IssueSort;
  value: string;
  id: string;
}

const cursorSchema = z
  .object({
    s: z.enum(ISSUE_SORTS),
    v: z.string().regex(/^\d{1,17}$/),
    id: z.uuid(),
  })
  .strict();

export function encodeCursor(cursor: ListCursor): string {
  return Buffer.from(
    JSON.stringify({ s: cursor.sort, v: cursor.value, id: cursor.id }),
    "utf8",
  ).toString("base64url");
}

function invalidCursor(): AppError {
  return new AppError(400, "INVALID_CURSOR", "The page cursor is not valid for this list");
}

export function decodeCursor(raw: string, sort: IssueSort): ListCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success || result.data.s !== sort) throw invalidCursor();
  return { sort, value: result.data.v, id: result.data.id };
}

export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export interface TrendRow {
  issueId: string;
  age: number;
  count: number;
}

export function buildTrends(
  issueIds: readonly string[],
  rows: readonly TrendRow[],
  days = TREND_DAYS,
): Map<string, number[]> {
  const trends = new Map(issueIds.map((id) => [id, Array.from({ length: days }, () => 0)]));
  for (const row of rows) {
    const trend = trends.get(row.issueId);
    if (!trend || row.age < 0 || row.age >= days) continue;
    trend[days - 1 - row.age] = (trend[days - 1 - row.age] ?? 0) + row.count;
  }
  return trends;
}

export function trendWindowStart(now: Date, days = TREND_DAYS): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
