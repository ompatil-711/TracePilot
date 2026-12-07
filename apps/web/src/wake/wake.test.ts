import { describe, expect, it } from "vitest";
import { runWake, type WakePhase } from "./wake";

function harness(health: boolean[], ready: boolean[], giveUpAfterMs = 120_000) {
  let clock = 0;
  const phases: WakePhase[] = [];
  const healthCalls = [...health];
  const readyCalls = [...ready];
  const answer = (queue: boolean[]) => () =>
    queue.shift() ? Promise.resolve({}) : Promise.reject(new Error("no answer"));

  const run = runWake({
    health: answer(healthCalls),
    ready: answer(readyCalls),
    onUpdate: (state) => phases.push(state.phase),
    signal: new AbortController().signal,
    now: () => clock,
    sleep: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
    giveUpAfterMs,
  });
  return { run, phases };
}

describe("runWake", () => {
  it("goes straight to ready when the server is awake", async () => {
    const { run, phases } = harness([true], [true]);
    expect(await run).toBe("ready");
    expect(phases).toEqual(["checking", "ready"]);
  });

  it("reports waking while health fails, then starting while the database connects", async () => {
    const { run, phases } = harness([false, false, true], [false, true]);
    expect(await run).toBe("ready");
    expect(phases).toEqual(["checking", "waking", "waking", "starting", "starting", "ready"]);
  });

  it("gives up and reports down after the time limit", async () => {
    const { run, phases } = harness(Array<boolean>(100).fill(false), [], 10_000);
    expect(await run).toBe("down");
    expect(phases.at(-1)).toBe("down");
    expect(phases.filter((phase) => phase === "waking")).toHaveLength(4);
  });

  it("stops quietly when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const phases: WakePhase[] = [];
    const result = await runWake({
      health: () => Promise.resolve({}),
      ready: () => Promise.resolve({}),
      onUpdate: (state) => phases.push(state.phase),
      signal: controller.signal,
    });
    expect(result).toBe("checking");
    expect(phases).toEqual(["checking"]);
  });
});
