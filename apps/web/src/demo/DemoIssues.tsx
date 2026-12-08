import { Link } from "react-router";
import type { Issue } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { changeOf, type Baseline } from "./demo-logic";

interface DemoIssuesProps {
  issues: Issue[] | undefined;
  loading: boolean;
  error: string | null;
  baseline: Baseline | null;
  watching: boolean;
  now: number;
  onRetry: () => void;
}

const STATUS_CLASS: Record<Issue["status"], string> = {
  open: "border-signal/40 bg-signal-wash text-signal",
  resolved: "border-ok/40 bg-ok-wash text-ok",
  ignored: "border-rule-strong text-ink-soft",
};

export function DemoIssues({
  issues,
  loading,
  error,
  baseline,
  watching,
  now,
  onRetry,
}: DemoIssuesProps) {
  return (
    <section aria-labelledby="demo-issues" className="panel overflow-hidden">
      <div className="titlebar justify-between">
        <h2 id="demo-issues" className="text-[14px] font-medium text-ink">
          Issues in the sample shop
        </h2>
        <p aria-live="polite" className="text-[13px] text-ink-soft">
          {watching ? "Watching for new events…" : issues ? `${issues.length} issues` : ""}
        </p>
      </div>
      {loading ? (
        <p className="px-5 py-8 text-[14px] text-ink-soft">Loading issues…</p>
      ) : error ? (
        <div className="flex flex-wrap items-center gap-3 px-5 py-8 text-[14px]">
          <p className="text-signal">{error}</p>
          <button type="button" onClick={onRetry} className="btn btn-secondary min-h-9">
            Try again
          </button>
        </div>
      ) : !issues || issues.length === 0 ? (
        <p className="px-5 py-8 text-[14px] text-ink-soft">
          No issues yet. Run a scenario above and the first one shows up here.
        </p>
      ) : (
        <ul className="divide-y divide-rule">
          {issues.map((issue) => {
            const change = changeOf(baseline, issue);
            return (
              <li
                key={issue.id}
                className={`grid gap-x-6 gap-y-1 px-5 py-4 sm:grid-cols-[1fr_auto] ${
                  change ? "bg-ok-wash" : ""
                }`}
              >
                <div className="min-w-0">
                  <Link
                    to={`/demo/issues/${issue.id}`}
                    className="block truncate font-mono text-[14px] text-ink underline decoration-transparent underline-offset-4 transition-colors hover:decoration-ink"
                    title={issue.title}
                  >
                    {issue.title}
                  </Link>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-soft">
                    <span
                      className={`rounded-full border px-2 py-px text-[12px] ${STATUS_CLASS[issue.status]}`}
                    >
                      {issue.status}
                    </span>
                    {issue.culprit ? <span className="font-mono">{issue.culprit}</span> : null}
                    <span>last seen {timeAgo(issue.lastSeen, now)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:justify-end">
                  {change ? (
                    <span className="rounded-full bg-ok px-2 py-px text-[12px] font-medium text-paper">
                      {change.kind === "new" ? "new" : `+${change.by}`}
                    </span>
                  ) : null}
                  <span className="text-[14px] tabular-nums text-ink">
                    {issue.eventCount.toLocaleString("en")}{" "}
                    <span className="text-ink-soft">
                      {issue.eventCount === 1 ? "event" : "events"}
                    </span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
