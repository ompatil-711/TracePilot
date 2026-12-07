import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/endpoints";
import { runWake, type WakeState } from "./wake";

interface WakeContextValue extends WakeState {
  retry: () => void;
}

const WakeContext = createContext<WakeContextValue | null>(null);

export function WakeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WakeState>({ phase: "checking", elapsedMs: 0 });
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const started = Date.now();
    const ticker = setInterval(() => {
      setState((current) =>
        current.phase === "ready" || current.phase === "down"
          ? current
          : { ...current, elapsedMs: Date.now() - started },
      );
    }, 1000);
    void runWake({
      health: (signal) => api.health(signal),
      ready: (signal) => api.ready(signal),
      onUpdate: setState,
      signal: controller.signal,
    }).finally(() => clearInterval(ticker));
    return () => {
      controller.abort();
      clearInterval(ticker);
    };
  }, [round]);

  const retry = useCallback(() => setRound((value) => value + 1), []);

  return <WakeContext value={{ ...state, retry }}>{children}</WakeContext>;
}

export function useWake(): WakeContextValue {
  const value = useContext(WakeContext);
  if (!value) throw new Error("useWake must be used inside WakeProvider");
  return value;
}
