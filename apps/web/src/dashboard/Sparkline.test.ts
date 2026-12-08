import { describe, expect, it } from "vitest";
import { sparkPoints } from "./Sparkline";

describe("sparkPoints", () => {
  it("spreads points across the width and scales to the busiest day", () => {
    expect(sparkPoints([0, 2, 4], 80, 24)).toBe("0,23 40,12 80,1");
  });

  it("draws a flat line at the bottom for a quiet issue and handles empty or single trends", () => {
    expect(sparkPoints([0, 0], 80, 24)).toBe("0,23 80,23");
    expect(sparkPoints([], 80, 24)).toBe("");
    expect(sparkPoints([3], 80, 24)).toBe("40,1");
  });
});
