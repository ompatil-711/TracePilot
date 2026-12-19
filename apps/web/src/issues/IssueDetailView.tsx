import { STATUS_CLASS } from "../dashboard/level";
import type { ReactNode } from "react";
import { WindowBar } from "../components/WindowBar";
import type { IssueDetail } from "../lib/endpoints";
import { dateTime, timeAgo } from "../lib/time";
import { countRedacted, pretty } from "./issue-format";
import { RedactedText } from "./RedactedText";
import { StackTrace } from "./StackTrace";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-ink-soft">{label}</dt>
      <dd className="mt-1 text-[15px] tabular-nums text-ink">{children}</dd>
    </div>
  );
}

interface IssueDetailViewProps {
  detail: IssueDetail;
  now: number;
  actions?: ReactNode;
  timeline?: ReactNode;
  related?: ReactNode;
  notes?: ReactNode;
}

export function IssueDetailView({
  detail,
  now,
  actions,
  timeline,
  related,
  notes,
}: IssueDetailViewProps) {
  const { issue, latestEvent: event, recentEvents } = detail;
  const context = event ? Object.entries(event.context) : [];
  const tags = event ? Object.entries(event.tags) : [];
  const hidden = event ? countRedacted(event.message) + countRedacted(event.context) : 0;

  return (
    <article aria-labelledby="issue-title" className="grid gap-8">
      <header>
        <p className="flex flex-wrap items-center gap-3 text-[13px] text-ink-soft">
          <span
            className={`rounded-full border px-2 py-px text-[12px] ${STATUS_CLASS[issue.status]}`}
          >
            {issue.status}
          </span>
          <span>{issue.level}</span>
          {issue.culprit ? <span className="font-mono">{issue.culprit}</span> : null}
        </p>
        <h1
          id="issue-title"
          className="mt-3 break-words font-mono text-[clamp(20px,2.4vw,28px)] leading-snug text-ink"
        >
          <RedactedText text={issue.title} />
        </h1>
        {hidden > 0 ? (
          <p className="mt-3 text-[14px] text-ink-soft">
            TracePilot removed {hidden} {hidden === 1 ? "secret" : "secrets"} from the latest event
            before storing it.
          </p>
        ) : null}
        {actions ? <div className="mt-5">{actions}</div> : null}
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-rule py-5 sm:grid-cols-4">
        <Fact label="Events">{issue.eventCount.toLocaleString("en")}</Fact>
        <Fact label="First seen">{timeAgo(issue.firstSeen, now)}</Fact>
        <Fact label="Last seen">{timeAgo(issue.lastSeen, now)}</Fact>
        <Fact label="Reopened">
          {issue.reopenedCount === 0 ? "never" : `${issue.reopenedCount}×`}
        </Fact>
      </dl>

      {timeline}

      {event ? (
        <>
          <section aria-labelledby="stack-title" className="panel overflow-hidden">
            <WindowBar title="Stack trace" />
            <h2 id="stack-title" className="sr-only">
              Stack trace
            </h2>
            <p className="border-b border-rule px-4 py-3 font-mono text-[14px] text-ink">
              <RedactedText text={event.message} />
            </p>
            <StackTrace frames={event.stack} />
          </section>

          <section aria-labelledby="context-title" className="grid gap-4 lg:grid-cols-2">
            <div className="card p-5">
              <h2 id="context-title" className="text-[16px] text-ink">
                Context of the latest event
              </h2>
              <dl className="mt-4 grid gap-3 text-[14px]">
                <div className="grid grid-cols-[7rem_1fr] gap-3">
                  <dt className="text-ink-soft">Time</dt>
                  <dd className="tabular-nums">{dateTime(event.occurredAt)}</dd>
                </div>
                {(
                  [
                    ["Service", event.service],
                    ["Environment", event.environment],
                    ["Release", event.release],
                  ] as const
                ).map(([label, value]) =>
                  value ? (
                    <div key={label} className="grid grid-cols-[7rem_1fr] gap-3">
                      <dt className="text-ink-soft">{label}</dt>
                      <dd className="font-mono">{value}</dd>
                    </div>
                  ) : null,
                )}
                {context.map(([key, value]) => (
                  <div key={key} className="grid grid-cols-[7rem_1fr] gap-3">
                    <dt className="truncate text-ink-soft">{key}</dt>
                    <dd>
                      <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[13px]">
                        <RedactedText text={pretty(value)} />
                      </pre>
                    </dd>
                  </div>
                ))}
              </dl>
              {tags.length > 0 ? (
                <ul aria-label="Tags" className="mt-4 flex flex-wrap gap-2">
                  {tags.map(([key, value]) => (
                    <li key={key} className="pill font-mono text-[12px]">
                      {key}: {value}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <div className="card p-5">
              <h2 className="text-[16px] text-ink">Recent events</h2>
              <ol className="mt-4 divide-y divide-rule">
                {recentEvents.map((recent) => (
                  <li key={recent.id} className="grid gap-1 py-2.5 text-[14px]">
                    <span className="flex justify-between gap-3 text-[13px] text-ink-soft">
                      <time dateTime={recent.occurredAt} className="tabular-nums">
                        {dateTime(recent.occurredAt)}
                      </time>
                      {recent.release ? <span className="font-mono">{recent.release}</span> : null}
                    </span>
                    <span className="truncate font-mono text-[13px]" title={recent.message}>
                      <RedactedText text={recent.message} />
                    </span>
                  </li>
                ))}
              </ol>
              {issue.eventCount > recentEvents.length ? (
                <p className="mt-3 text-[13px] text-ink-soft">
                  Showing the latest {recentEvents.length} of{" "}
                  {issue.eventCount.toLocaleString("en")} events.
                </p>
              ) : null}
            </div>
          </section>
        </>
      ) : (
        <p className="text-[14px] text-ink-soft">No events are stored for this issue yet.</p>
      )}

      {related}

      {notes}
    </article>
  );
}
