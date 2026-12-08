import { describe, expect, it } from "vitest";
import { buildDaily, totalOf } from "./stats.js";

describe("buildDaily", () => {
  it("splits counts by level into 7 day slots, today last", () => {
    const daily = buildDaily([
      { level: "error", age: 0, count: 4 },
      { level: "warning", age: 0, count: 2 },
      { level: "info", age: 6, count: 1 },
      { level: "error", age: 7, count: 9 },
      { level: "fatal", age: 1, count: 5 },
    ]);
    expect(daily).toHaveLength(7);
    expect(daily[6]).toEqual({ error: 4, warning: 2, info: 0 });
    expect(daily[0]).toEqual({ error: 0, warning: 0, info: 1 });
    expect(daily.reduce((sum, day) => sum + totalOf(day), 0)).toBe(7);
  });
});
