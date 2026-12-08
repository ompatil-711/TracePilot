import { dateLabels } from "./issue-logic";
import { share } from "./overview-logic";

export function IssueTimeline({ timeline, now }: { timeline: number[]; now: number }) {
  const labels = dateLabels(timeline.length, now);
  const top = Math.max(1, ...timeline);
  const total = timeline.reduce((sum, count) => sum + count, 0);
  const lastIndex = timeline.length - 1;

  return (
    <figure aria-labelledby="timeline-title" className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <figcaption id="timeline-title" className="text-[16px] text-ink">
          Events, last {timeline.length} days
        </figcaption>
        <p className="text-[13px] tabular-nums text-ink-soft">
          {total.toLocaleString("en")} in total
        </p>
      </div>
      {total === 0 ? (
        <p className="mt-6 mb-2 text-center text-[14px] text-ink-soft">
          No events in the last {timeline.length} days.
        </p>
      ) : (
        <div aria-hidden="true" className="mt-5">
          <div className="flex h-28 items-end gap-1">
            {timeline.map((count, index) => (
              <div
                key={labels[index]}
                title={`${labels[index]}: ${count}`}
                className="flex h-full min-w-0 flex-1 items-end rounded-sm bg-sheet-strong"
              >
                {count > 0 ? (
                  <div
                    className="w-full rounded-sm bg-signal"
                    style={{ height: `${Math.max(4, share(count, top))}%` }}
                  />
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[12px] text-ink-soft">
            <span>{labels[0]}</span>
            <span>{labels[lastIndex]}</span>
          </div>
        </div>
      )}
      <table className="sr-only">
        <caption>Events per day for this issue, oldest first</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Events</th>
          </tr>
        </thead>
        <tbody>
          {timeline.map((count, index) => (
            <tr key={labels[index]}>
              <th scope="row">{labels[index]}</th>
              <td>{count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
