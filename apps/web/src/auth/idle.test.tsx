import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVITY_KEY,
  IDLE_CHECK_MS,
  IDLE_LIMIT_MS,
  isIdle,
  readActivity,
  useIdleLogout,
} from "./idle";

function Probe({ onIdle }: { onIdle: () => void }) {
  useIdleLogout(onIdle);
  return null;
}

describe("isIdle", () => {
  it("is idle only after a full hour without activity", () => {
    expect(isIdle(0, IDLE_LIMIT_MS - 1)).toBe(false);
    expect(isIdle(0, IDLE_LIMIT_MS)).toBe(true);
  });

  it("falls back when the stored time is missing or broken", () => {
    localStorage.setItem(ACTIVITY_KEY, "not-a-number");
    expect(readActivity(42)).toBe(42);
  });
});

describe("useIdleLogout", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("logs out once after one hour with no clicks or keys", () => {
    const onIdle = vi.fn();
    render(<Probe onIdle={onIdle} />);
    act(() => void vi.advanceTimersByTime(IDLE_LIMIT_MS - IDLE_CHECK_MS));
    expect(onIdle).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(IDLE_CHECK_MS * 3));
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("keeps the session while the user is active", () => {
    const onIdle = vi.fn();
    render(<Probe onIdle={onIdle} />);
    for (let i = 0; i < 4; i += 1) {
      act(() => void vi.advanceTimersByTime(30 * 60 * 1000));
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown")));
    }
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("counts activity from another tab of the same app", () => {
    const onIdle = vi.fn();
    render(<Probe onIdle={onIdle} />);
    act(() => void vi.advanceTimersByTime(50 * 60 * 1000));
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    act(() => void vi.advanceTimersByTime(30 * 60 * 1000));
    expect(onIdle).not.toHaveBeenCalled();
  });
});
