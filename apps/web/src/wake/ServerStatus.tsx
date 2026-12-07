import { useWake } from "./WakeProvider";

const LABELS = {
  checking: "Checking the server",
  waking: "Waking the server",
  starting: "Connecting to the database",
  ready: "Server ready",
  down: "Server not answering",
} as const;

export function ServerStatus() {
  const { phase, elapsedMs, retry } = useWake();
  const seconds = Math.floor(elapsedMs / 1000);
  const busy = phase === "checking" || phase === "waking" || phase === "starting";

  return (
    <p role="status" className="flex items-center gap-2 text-[14px] text-ink-soft">
      <span
        aria-hidden="true"
        className={`inline-block size-2 rounded-full ${
          phase === "ready" ? "bg-ok" : phase === "down" ? "bg-signal" : "bg-ink-soft animate-pulse"
        }`}
      />
      <span>
        {LABELS[phase]}
        {busy && seconds >= 2 ? <span className="tabular-nums">, {seconds}s</span> : null}
      </span>
      {phase === "down" ? (
        <button type="button" onClick={retry} className="link min-h-11 text-ink">
          Try again
        </button>
      ) : null}
    </p>
  );
}
