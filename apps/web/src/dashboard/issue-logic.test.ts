import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import type { IssueNote } from "../lib/endpoints";
import { actionProblem, dateLabels, noteAuthor, noteProblem, statusActions } from "./issue-logic";

describe("dateLabels", () => {
  it("labels days oldest first and ends with today", () => {
    const now = Date.UTC(2026, 11, 8, 12);
    expect(dateLabels(3, now)).toEqual(["6 Dec", "7 Dec", "Today"]);
  });
});

describe("statusActions", () => {
  it("offers resolve and ignore for open issues, and a way back otherwise", () => {
    expect(statusActions("open").map((action) => action.status)).toEqual(["resolved", "ignored"]);
    expect(statusActions("resolved")).toMatchObject([{ status: "open", label: "Reopen" }]);
    expect(statusActions("ignored")).toMatchObject([{ status: "open", label: "Stop ignoring" }]);
  });
});

describe("noteProblem", () => {
  it("checks empty, length and control characters", () => {
    expect(noteProblem("  ", 10)).toBe("Write something first.");
    expect(noteProblem("  ", 10, true)).toBeNull();
    expect(noteProblem(" fixed ", 5)).toBeNull();
    expect(noteProblem("too long", 5)).toBe("Keep it to 5 characters.");
    expect(noteProblem("bad\u0007bell", 50)).toMatch(/control/);
    expect(noteProblem("line one\nline two", 50)).toBeNull();
  });
});

describe("actionProblem", () => {
  it("uses the server message for limits and known messages for sessions", () => {
    expect(actionProblem(new ApiError(429, "RATE_LIMITED", "Too many changes"))).toBe(
      "Too many changes",
    );
    expect(actionProblem(new ApiError(429, "DEMO_NOTES_FULL", "Enough notes"))).toBe(
      "Enough notes",
    );
    expect(actionProblem(new ApiError(401, "DEMO_SESSION_REQUIRED", "x"))).toMatch(/session/);
    expect(actionProblem(new Error("boom"))).toMatch(/something went wrong/i);
  });
});

describe("noteAuthor", () => {
  it("names the author and marks your own notes", () => {
    const note: IssueNote = {
      id: "n",
      kind: "comment",
      body: "x",
      author: "member",
      mine: true,
      createdAt: "",
    };
    expect(noteAuthor(note)).toBe("Team member (you)");
    expect(noteAuthor({ ...note, author: "demo", mine: false })).toBe("Demo visitor");
  });
});
