import { Link } from "react-router";
import type { ListIssue, ProjectStats } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { RedactedText } from "../issues/RedactedText";
import { ErrorState } from "./ErrorState";
import { EventsChart } from "./EventsChart";
import { levelDot } from "./level";
import { issuePath, useSource } from "./source";

function Tile({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="card px-5 py-4">
      <dt className="text-[13px] text-ink-soft">{label}</dt>
      <dd className="mt-1 text-[28px] leading-tight tabular-nums text-ink">
        {value.toLocaleString("en")}
      </dd>
      {note ? <dd className="mt-1 text-[13px] text-ink-soft">{note}</dd> : null}
    </div>
  );
}

function NoisiestIssues({
  issues,
  error,
  onRetry,
  now,
}: {
  issues: ListIssue[] | undefined;
  error: unknown;
  onRetry: () => void;
  now: number;
}) {
  const source = useSource();
  return (
    <section aria-labelledby="noisiest-title" className="card p-5 sm:p-6">
      <h2 id="noisiest-title" className="text-[17px] text-ink">
        Noisiest open issues
      </h2>
      {error ? (
        <div className="mt-4">
          <ErrorState error={error} onRetry={onRetry} />
        </div>
      ) : !issues ? (
        <div aria-busy="true" aria-label="Loading issues" className="mt-4 grid gap-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-10 animate-pulse rounded-md bg-sheet-strong" />
          ))}
        </div>
      ) : issues.length === 0 ? (
        <p className="mt-4 text-[14px] text-ink-soft">No open issues. Nice.</p>
      ) : (
        <ol className="mt-3 divide-y divide-rule">
          {issues.map((issue) => (
            <li key={issue.id}>
              <Link
                to={issuePath(source, issue.id)}
                className="group flex min-h-12 items-center gap-3 py-2.5"
              >
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${levelDot(issue.level)}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[14px] text-ink group-hover:underline">
                    <RedactedText text={issue.title} />
                  </span>
                  <span className="block text-[12px] text-ink-soft">
                    {issue.level} · last seen {timeAgo(issue.lastSeen, now)}
                  </span>
                </span>
                <span className="shrink-0 text-[14px] tabular-nums text-ink-soft">
                  {issue.eventCount.toLocaleString("en")}
                  <span className="sr-only"> events</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Releases({ releases, now }: { releases: ProjectStats["releases"]; now: number }) {
  return (
    <section aria-labelledby="releases-title" className="card p-5 sm:p-6">
      <h2 id="releases-title" className="text-[17px] text-ink">
        Releases
      </h2>
      {releases.length === 0 ? (
        <p className="mt-4 text-[14px] text-ink-soft">No releases reported yet.</p>
      ) : (
        <table className="mt-3 w-full text-[14px]">
          <thead className="text-left text-[12px] text-ink-soft">
            <tr>
              <th scope="col" className="py-2 font-normal">
                Release
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Events
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Last seen
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {releases.map((release) => (
              <tr key={release.release}>
                <th scope="row" className="py-2.5 text-left font-mono font-normal text-ink">
                  {release.release}
                </th>
                <td className="py-2.5 text-right tabular-nums text-ink-soft">
                  {release.events.toLocaleString("en")}
                </td>
                <td className="py-2.5 text-right text-ink-soft">
                  {timeAgo(release.lastSeen, now)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function OverviewView({
  stats,
  noisiest,
  noisiestError,
  onRetryNoisiest,
  now,
}: {
  stats: ProjectStats;
  noisiest: ListIssue[] | undefined;
  noisiestError: unknown;
  onRetryNoisiest: () => void;
  now: number;
}) {
  const { totals } = stats;
  return (
    <div className="grid grid-cols-1 gap-6">
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile
          label="Open issues"
          value={totals.openIssues}
          note={`${totals.resolvedIssues} resolved · ${totals.ignoredIssues} ignored`}
        />
        <Tile label="New issues, 7 days" value={totals.newIssues7d} />
        <Tile label="Events, 24 hours" value={totals.events24h} />
        <Tile label="Events, 7 days" value={totals.events7d} />
      </dl>
      <EventsChart daily={stats.daily} now={now} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NoisiestIssues
          issues={noisiest}
          error={noisiestError}
          onRetry={onRetryNoisiest}
          now={now}
        />
        <Releases releases={stats.releases} now={now} />
      </div>
    </div>
  );
}
