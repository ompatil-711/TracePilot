export type WakePhase = "checking" | "waking" | "starting" | "ready" | "down";

export interface WakeState {
  phase: WakePhase;
  elapsedMs: number;
}

export interface WakeDeps {
  health: (signal: AbortSignal) => Promise<unknown>;
  ready: (signal: AbortSignal) => Promise<unknown>;
  onUpdate: (state: WakeState) => void;
  signal: AbortSignal;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  attemptTimeoutMs?: number;
  retryEveryMs?: number;
  giveUpAfterMs?: number;
}

export const WAKE_DEFAULTS = {
  attemptTimeoutMs: 10_000,
  retryEveryMs: 2_500,
  giveUpAfterMs: 120_000,
};

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function attempt(
  call: (signal: AbortSignal) => Promise<unknown>,
  outer: AbortSignal,
  timeoutMs: number,
): Promise<boolean> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  outer.addEventListener("abort", stop);
  const timer = setTimeout(stop, timeoutMs);
  try {
    await call(controller.signal);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    outer.removeEventListener("abort", stop);
  }
}

export async function runWake(deps: WakeDeps): Promise<WakePhase> {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? defaultSleep;
  const timeoutMs = deps.attemptTimeoutMs ?? WAKE_DEFAULTS.attemptTimeoutMs;
  const retryMs = deps.retryEveryMs ?? WAKE_DEFAULTS.retryEveryMs;
  const giveUpMs = deps.giveUpAfterMs ?? WAKE_DEFAULTS.giveUpAfterMs;
  const started = now();
  const report = (phase: WakePhase) => deps.onUpdate({ phase, elapsedMs: now() - started });

  report("checking");
  let phase: "health" | "ready" = "health";
  let first = true;

  while (!deps.signal.aborted) {
    const ok = await attempt(phase === "health" ? deps.health : deps.ready, deps.signal, timeoutMs);
    if (deps.signal.aborted) break;

    if (ok && phase === "ready") {
      report("ready");
      return "ready";
    }
    if (ok) {
      phase = "ready";
      if (!first) report("starting");
      continue;
    }

    first = false;
    if (now() - started >= giveUpMs) {
      report("down");
      return "down";
    }
    report(phase === "health" ? "waking" : "starting");
    await sleep(retryMs, deps.signal);
  }
  return "checking";
}
