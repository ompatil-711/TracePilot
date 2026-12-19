import { describe, expect, it } from "vitest";
import { embeddingText, MAX_EMBEDDING_TEXT, MAX_NOTE_CHARS } from "./embedding-text.js";

describe("embeddingText", () => {
  it("builds type, normalised message and in-app frames", () => {
    const text = embeddingText({
      type: "TypeError",
      message: "Cannot read id of order 3f2b8c1a-1111-4222-8333-444455556666",
      stack: [
        { file: "/app/node_modules/express/lib/router.js", function: "handle" },
        { file: "/app/src/cart.ts", function: "addItem", line: 12 },
        { file: "node:internal/process", function: "tick" },
      ],
    });
    expect(text).toContain("type: TypeError");
    expect(text).toContain("<uuid>");
    expect(text).toContain("frames: ");
    expect(text).toContain("addItem");
    expect(text).not.toContain("node_modules");
    expect(text).not.toContain("resolution:");
  });

  it("redacts secrets in the message and the note", () => {
    const text = embeddingText({
      type: "Error",
      message: "login failed for om@example.com password=hunter2",
      stack: [],
      resolutionNote: "Rotated token=abc123secret and fixed the null check",
    });
    expect(text).not.toContain("om@example.com");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("abc123secret");
    expect(text).toContain("resolution: Rotated");
  });

  it("keeps the note and the whole text within limits", () => {
    const text = embeddingText({
      type: "Error",
      message: "x",
      stack: [],
      resolutionNote: "n".repeat(MAX_NOTE_CHARS * 3),
    });
    expect(text.split("resolution: ")[1]!.length).toBeLessThanOrEqual(MAX_NOTE_CHARS);
    expect(text.length).toBeLessThanOrEqual(MAX_EMBEDDING_TEXT);
  });
});
