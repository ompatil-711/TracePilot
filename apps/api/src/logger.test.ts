import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { REDACTED_PATHS } from "./logger.js";

describe("logger redaction", () => {
  it("never writes secrets", () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logger = pino({ redact: { paths: REDACTED_PATHS, censor: "[redacted]" } }, sink);
    logger.info({
      req: {
        headers: { authorization: "Bearer abc.def", cookie: "rt=secret", "x-api-key": "tp_live_x" },
      },
      body: { password: "hunter2", apiKey: "tp_live_y" },
    });
    const output = lines.join("");
    for (const secret of ["abc.def", "rt=secret", "tp_live_x", "hunter2", "tp_live_y"]) {
      expect(output).not.toContain(secret);
    }
  });
});
