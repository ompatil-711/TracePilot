import type { Scenario, TriggerResult } from "../lib/endpoints";

interface ScenarioCardProps {
  scenario: Scenario;
  step: number;
  running: boolean;
  disabled: boolean;
  result: TriggerResult | undefined;
  onRun: () => void;
}

export function ScenarioCard({
  scenario,
  step,
  running,
  disabled,
  result,
  onRun,
}: ScenarioCardProps) {
  const titleId = `scenario-${scenario.id}`;
  return (
    <article aria-labelledby={titleId} className="card flex flex-col p-5">
      <p className="font-mono text-[12px] text-ink-soft">
        {String(step).padStart(2, "0")} · {scenario.events}{" "}
        {scenario.events === 1 ? "event" : "events"}
      </p>
      <h3 id={titleId} className="mt-2 text-[18px] text-ink">
        {scenario.title}
      </h3>
      <p className="mt-2 flex-1 text-[14px] text-ink-soft">{scenario.description}</p>
      <div aria-live="polite">
        {result ? (
          <p className="mt-4 rounded-md border border-ok/30 bg-ok-wash px-3 py-2 text-[14px] text-ink">
            <span className="font-medium text-ok">Look for: </span>
            {scenario.notice}
            {result.delivered ? null : (
              <span className="mt-1 block text-ink-soft">
                Delivery is slow right now; the list will catch up.
              </span>
            )}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRun}
        disabled={disabled}
        aria-describedby={titleId}
        className="btn btn-secondary mt-4 self-start disabled:cursor-not-allowed disabled:opacity-50"
      >
        {running ? "Sending…" : result ? "Run again" : "Run"}
      </button>
    </article>
  );
}
