import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AppError } from "../http/errors.js";
import { buildTrends, decodeCursor, encodeCursor, escapeLike } from "./issue-list.js";

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
  } catch (error) {
    return error instanceof AppError ? error.code : "OTHER";
  }
  return undefined;
}

describe("list cursor", () => {
  it("round-trips", () => {
    const cursor = { sort: "events" as const, value: "42", id: randomUUID() };
    expect(decodeCursor(encodeCursor(cursor), "events")).toEqual(cursor);
  });

  it("refuses a cursor made for another sort", () => {
    const raw = encodeCursor({ sort: "events", value: "42", id: randomUUID() });
    expect(codeOf(() => decodeCursor(raw, "last_seen"))).toBe("INVALID_CURSOR");
  });

  it("refuses garbage and tampered values", () => {
    const tampered = Buffer.from(
      JSON.stringify({ s: "events", v: "1; DROP TABLE issues", id: randomUUID() }),
    ).toString("base64url");
    for (const raw of ["not-base64!", "e30", tampered]) {
      expect(
        codeOf(() => decodeCursor(raw, "events")),
        raw,
      ).toBe("INVALID_CURSOR");
    }
  });
});

describe("escapeLike", () => {
  it("makes wildcard characters literal", () => {
    expect(escapeLike("100%_off\\now")).toBe("100\\%\\_off\\\\now");
    expect(escapeLike("plain text")).toBe("plain text");
  });
});

describe("buildTrends", () => {
  it("puts counts in day slots, oldest first, today last", () => {
    const trends = buildTrends(
      ["a", "b"],
      [
        { issueId: "a", age: 0, count: 3 },
        { issueId: "a", age: 13, count: 1 },
        { issueId: "a", age: 14, count: 9 },
        { issueId: "x", age: 0, count: 5 },
      ],
    );
    expect(trends.get("a")).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
    expect(trends.get("b")).toEqual(Array.from({ length: 14 }, () => 0));
    expect(trends.has("x")).toBe(false);
  });
});
