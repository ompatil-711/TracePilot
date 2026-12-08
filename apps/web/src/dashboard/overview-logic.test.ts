import { describe, expect, it } from "vitest";
import { dayLabels, describeDay, share } from "./overview-logic";

describe("dayLabels", () => {
  it("names the last two days and uses weekdays before that", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(dayLabels(7, now)).toEqual(["Wed", "Thu", "Fri", "Sat", "Sun", "Yesterday", "Today"]);
  });
});

describe("share", () => {
  it("gives a percentage with one decimal and never divides by zero", () => {
    expect(share(1, 3)).toBe(33.3);
    expect(share(5, 0)).toBe(0);
  });
});

describe("describeDay", () => {
  it("reads a day out for screen readers", () => {
    expect(describeDay("Today", { error: 4, warning: 1, info: 0 })).toBe(
      "Today: 5 events (4 errors, 1 warning)",
    );
    expect(describeDay("Mon", { error: 0, warning: 0, info: 0 })).toBe("Mon: no events");
    expect(describeDay("Tue", { error: 0, warning: 0, info: 1 })).toBe("Tue: 1 event (1 info)");
  });
});
