import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  filtersFrom,
  filtersToParams,
  isFiltered,
  PAGE_SIZE,
  toQuery,
} from "./issue-filters";

describe("filtersFrom", () => {
  it("uses defaults for missing or unknown values", () => {
    expect(filtersFrom(new URLSearchParams())).toEqual(DEFAULT_FILTERS);
    expect(
      filtersFrom(new URLSearchParams("status=deleted&level=fatal&sort=title&release=%20")),
    ).toEqual(DEFAULT_FILTERS);
  });

  it("reads valid values and caps the search length", () => {
    const filters = filtersFrom(
      new URLSearchParams(
        `status=all&level=warning&release=1.4.1&sort=events&q=${"x".repeat(150)}`,
      ),
    );
    expect(filters).toMatchObject({
      status: "all",
      level: "warning",
      release: "1.4.1",
      sort: "events",
    });
    expect(filters.q).toHaveLength(100);
  });
});

describe("filtersToParams", () => {
  it("leaves defaults out so the URL stays short, and round-trips", () => {
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe("");
    const filters = {
      ...DEFAULT_FILTERS,
      level: "error" as const,
      q: " coupon ",
      sort: "events" as const,
    };
    const params = filtersToParams(filters);
    expect(params.toString()).toBe("level=error&q=coupon&sort=events");
    expect(filtersFrom(params)).toEqual({ ...filters, q: "coupon" });
    expect(isFiltered(filters)).toBe(true);
    expect(isFiltered(DEFAULT_FILTERS)).toBe(false);
  });
});

describe("toQuery", () => {
  it("drops empty values and sets the page size", () => {
    expect(toQuery({ ...DEFAULT_FILTERS, q: "   " })).toEqual({
      status: "open",
      level: undefined,
      release: undefined,
      q: undefined,
      sort: "last_seen",
      limit: PAGE_SIZE,
    });
  });
});
