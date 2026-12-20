import { useEffect, useRef } from "react";

export const IDLE_LIMIT_MS = 60 * 60 * 1000;
export const IDLE_CHECK_MS = 30_000;
export const ACTIVITY_KEY = "tracepilot.last-activity";
const WRITE_EVERY_MS = 15_000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

export function isIdle(lastActivity: number, now: number, limit = IDLE_LIMIT_MS): boolean {
  return now - lastActivity >= limit;
}

export function readActivity(fallback: number): number {
  try {
    const value = Number(localStorage.getItem(ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writeActivity(at: number): void {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(at));
  } catch {
    return;
  }
}

export function useIdleLogout(onIdle: () => void, limit = IDLE_LIMIT_MS): void {
  const onIdleRef = useRef(onIdle);
  useEffect(() => {
    onIdleRef.current = onIdle;
  }, [onIdle]);

  useEffect(() => {
    let lastWrite = Date.now();
    let fired = false;
    writeActivity(lastWrite);

    const record = () => {
      const now = Date.now();
      if (now - lastWrite < WRITE_EVERY_MS) return;
      lastWrite = now;
      writeActivity(now);
    };
    const check = () => {
      if (fired) return;
      const now = Date.now();
      if (isIdle(Math.max(readActivity(lastWrite), lastWrite), now, limit)) {
        fired = true;
        onIdleRef.current();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, record, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, IDLE_CHECK_MS);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, record);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [limit]);
}
