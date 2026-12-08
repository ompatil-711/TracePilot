import type { LevelCounts } from "../lib/endpoints";
import { dayLabels, dayTotal, describeDay, LEVELS, share } from "./overview-logic";

const LEVEL_STYLE = {
  error: { bar: "bg-signal", label: "Errors" },
  warning: { bar: "bg-warn", label: "Warnings" },
  info: { bar: "bg-ink-soft", label: "Info" },
} as const;

export function EventsChart({ daily, now }: { daily: LevelCounts[]; now: number }) {
  const labels = dayLabels(daily.length, now);
  const top = Math.max(1, ...daily.map(dayTotal));
  const empty = daily.every((day) => dayTotal(day) === 0);

  return (
    <figure className="card p-5 sm:p-6" aria-labelledby="events-chart-title">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <figcaption id="events-chart-title" className="text-[17px] text-ink">
          Events per day
        </figcaption>
        <ul className="flex flex-wrap gap-4 text-[13px] text-ink-soft" aria-label="Legend">
          {LEVELS.map((level) => (
            <li key={level} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2.5 rounded-sm ${LEVEL_STYLE[level].bar}`}
              />
              {LEVEL_STYLE[level].label}
            </li>
          ))}
        </ul>
      </div>

      {empty ? (
        <p className="mt-10 mb-6 text-center text-[14px] text-ink-soft">
          No events in the last 7 days.
        </p>
      ) : (
        <div aria-hidden="true" className="mt-6 grid grid-cols-7 gap-2 sm:gap-4">
          {daily.map((day, index) => {
            const total = dayTotal(day);
            return (
              <div key={labels[index]} className="flex flex-col items-center gap-2">
                <span className="text-[12px] tabular-nums text-ink-soft">
                  {total > 0 ? total.toLocaleString("en") : ""}
                </span>
                <div className="flex h-40 w-full max-w-12 flex-col justify-end overflow-hidden rounded-sm bg-sheet-strong">
                  {[...LEVELS]
                    .reverse()
                    .map((level) =>
                      day[level] > 0 ? (
                        <div
                          key={level}
                          className={LEVEL_STYLE[level].bar}
                          style={{ height: `${share(day[level], top)}%` }}
                        />
                      ) : null,
                    )}
                </div>
                <span className="text-[12px] text-ink-soft">{labels[index]}</span>
              </div>
            );
          })}
        </div>
      )}

      <table className="sr-only">
        <caption>Events per day for the last 7 days, oldest first</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Errors</th>
            <th scope="col">Warnings</th>
            <th scope="col">Info</th>
          </tr>
        </thead>
        <tbody>
          {daily.map((day, index) => (
            <tr key={labels[index]} aria-label={describeDay(labels[index] ?? "", day)}>
              <th scope="row">{labels[index]}</th>
              <td>{day.error}</td>
              <td>{day.warning}</td>
              <td>{day.info}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
