import { describe, expect, it } from "vitest";
import type { StackFrame } from "../lib/endpoints";
import {
  countRedacted,
  firstAppFrame,
  groupFrames,
  location,
  shortPath,
  splitRedacted,
} from "./issue-format";

const app = (fn: string): StackFrame => ({ file: "/srv/app/shop.js", function: fn, inApp: true });
const lib = (fn: string): StackFrame => ({ file: "node:internal/x", function: fn, inApp: false });

describe("groupFrames", () => {
  it("keeps app frames and folds runs of library frames", () => {
    const groups = groupFrames([lib("a"), app("b"), lib("c"), lib("d"), app("e")]);
    expect(groups.map((group) => group.kind)).toEqual(["hidden", "app", "hidden", "app"]);
    expect(groups[2]).toMatchObject({ kind: "hidden", start: 2 });
    expect(groups[2]?.kind === "hidden" && groups[2].frames).toHaveLength(2);
    expect(groups[3]).toMatchObject({ kind: "app", index: 4 });
  });

  it("treats frames without inApp as library frames", () => {
    expect(groupFrames([{ file: "x.js" }])[0]?.kind).toBe("hidden");
  });

  it("handles an empty stack", () => {
    expect(groupFrames([])).toEqual([]);
  });
});

describe("firstAppFrame", () => {
  it("finds the crash site in your own code", () => {
    expect(firstAppFrame([lib("a"), app("b"), app("c")])).toBe(1);
    expect(firstAppFrame([lib("a")])).toBe(-1);
  });
});

describe("shortPath and location", () => {
  it.each([
    ["/opt/render/project/src/apps/api/dist/demo/sample-shop.js", "demo/sample-shop.js"],
    ["C:\\work\\shop\\src\\cart.ts", "src/cart.ts"],
    ["node:internal/process/task_queues", "node:internal/process/task_queues"],
    ["native", "native"],
  ])("%s becomes %s", (file, short) => {
    expect(shortPath(file)).toBe(short);
  });

  it("adds line and column when known", () => {
    expect(location({ file: "/a/b/c.js", line: 18, column: 41 })).toBe("b/c.js:18:41");
    expect(location({ file: "/a/b/c.js", line: 18 })).toBe("b/c.js:18");
    expect(location({ file: "/a/b/c.js" })).toBe("b/c.js");
  });
});

describe("splitRedacted", () => {
  it("splits text around redaction markers", () => {
    expect(splitRedacted("Login failed for [REDACTED] with password=[REDACTED]")).toEqual([
      { redacted: false, text: "Login failed for " },
      { redacted: true },
      { redacted: false, text: " with password=" },
      { redacted: true },
    ]);
  });

  it("leaves plain text alone", () => {
    expect(splitRedacted("plain")).toEqual([{ redacted: false, text: "plain" }]);
    expect(splitRedacted("")).toEqual([]);
  });

  it("counts markers in nested values", () => {
    expect(countRedacted({ body: { email: "[REDACTED]", password: "[REDACTED]" } })).toBe(2);
    expect(countRedacted("none")).toBe(0);
    expect(countRedacted(undefined)).toBe(0);
  });
});
