import { describe, expect, it } from "vitest";
import { inviteMessage, queueHealth, usedPercent } from "./admin-logic";

const COUNTS = { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 10 };

describe("admin logic", () => {
  it("works out how much of a limit is used", () => {
    expect(usedPercent(0, 200)).toBe(0);
    expect(usedPercent(50, 200)).toBe(25);
    expect(usedPercent(500, 200)).toBe(100);
    expect(usedPercent(5, 0)).toBe(0);
  });

  it("describes the queue", () => {
    expect(queueHealth(COUNTS)).toEqual({ ok: true, text: "Nothing waiting" });
    expect(queueHealth({ ...COUNTS, waiting: 2, delayed: 1 }).text).toBe("3 in progress");
    expect(queueHealth({ ...COUNTS, failed: 1 })).toEqual({ ok: false, text: "1 failed job" });
  });

  it("keeps the invite code out of the link", () => {
    const text = inviteMessage("https://x.example", "tpi_abc");
    expect(text).toContain("https://x.example/signup\n");
    expect(text).toContain("tpi_abc");
  });
});
