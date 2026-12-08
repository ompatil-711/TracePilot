import { afterEach, describe, expect, it } from "vitest";
import { hideHint, parseHidden, readHidden } from "./hints";

afterEach(() => {
  window.localStorage.clear();
});

describe("hints", () => {
  it("parses only known hint ids and survives bad data", () => {
    expect([...parseHidden('["overview","nope",3]')]).toEqual(["overview"]);
    expect(parseHidden("{not json").size).toBe(0);
    expect(parseHidden('{"overview":true}').size).toBe(0);
    expect(parseHidden(null).size).toBe(0);
  });

  it("remembers hidden hints", () => {
    hideHint("issues");
    hideHint("issues");
    hideHint("issue");
    expect([...readHidden()]).toEqual(["issues", "issue"]);
  });
});
