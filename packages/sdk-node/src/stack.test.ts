import { describe, expect, it } from "vitest";
import { parseStack } from "./stack.js";

describe("parseStack", () => {
  it("reads V8 frames and marks app code", () => {
    const stack = [
      "TypeError: boom",
      "    at onMessage (/app/src/chat/socket.ts:42:17)",
      "    at async route (file:///app/src/chat/router.ts:10:3)",
      "    at /app/src/index.ts:5:1",
      "    at emit (/app/node_modules/ws/lib/websocket.js:300:9)",
      "    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)",
    ].join("\n");
    expect(parseStack(stack)).toEqual([
      { file: "/app/src/chat/socket.ts", function: "onMessage", line: 42, column: 17, inApp: true },
      { file: "/app/src/chat/router.ts", function: "route", line: 10, column: 3, inApp: true },
      { file: "/app/src/index.ts", line: 5, column: 1, inApp: true },
      {
        file: "/app/node_modules/ws/lib/websocket.js",
        function: "emit",
        line: 300,
        column: 9,
        inApp: false,
      },
      {
        file: "node:internal/process/task_queues",
        function: "process.processTicksAndRejections",
        line: 95,
        column: 5,
        inApp: false,
      },
    ]);
  });

  it("handles Windows paths and missing stacks", () => {
    expect(parseStack("Error\n    at f (C:\\app\\src\\a.ts:1:2)")[0]?.file).toBe(
      "C:\\app\\src\\a.ts",
    );
    expect(parseStack(undefined)).toEqual([]);
    expect(parseStack("no frames here")).toEqual([]);
  });
});
