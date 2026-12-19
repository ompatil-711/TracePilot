import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { RedactedText } from "../issues/RedactedText";
import type { SimilarResult } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { matchLabel } from "./issue-logic";
import { STATUS_CLASS } from "./level";
import { issuePath, useSource } from "./source";

export function SimilarIssues({ issueId, now }: { issueId: string; now: number }) {
  const source = useSource();
  const load = source.similar;
  const similar = useQuery({
    queryKey: [...source.key, "issue", issueId, "similar"],
    queryFn: () => (load ? load(issueId) : Promise.resolve<SimilarResult | null>(null)),
    enabled: Boolean(load),
    retry: false,
  });

  if (!load) return null;

  let body;
  if (similar.isPending) {
    body = (
      <div aria-busy="true" aria-label="Looking for similar issues" className="mt-4 grid gap-2">
        <div className="h-12 animate-pulse rounded-md bg-sheet" />
        <div className="h-12 animate-pulse rounded-md bg-sheet" />
      </div>
    );
  } else if (similar.isError || !similar.data) {
    body = (
      <p className="mt-3 text-[14px] text-ink-soft">
        Could not load similar issues.{" "}
        <button type="button" className="link" onClick={() => void similar.refetch()}>
          Try again
        </button>
      </p>
    );
  } else if (!similar.data.embedded) {
    body = (
      <p className="mt-3 text-[14px] text-ink-soft">
        Similar issues show up once TracePilot&apos;s AI has read this issue. If AI is off for this
        project, this list stays empty.
      </p>
    );
  } else if (similar.data.similar.length === 0) {
    body = (
      <p className="mt-3 text-[14px] text-ink-soft">
        No close match in this project yet. This looks like a new kind of error.
      </p>
    );
  } else {
    body = (
      <ol className="mt-3 divide-y divide-rule">
        {similar.data.similar.map((item) => (
          <li key={item.id} className="grid gap-1.5 py-3">
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft">
              <span
                className={`rounded-full border px-2 py-px text-[12px] ${STATUS_CLASS[item.status]}`}
              >
                {item.status}
              </span>
              <span className="tabular-nums text-ink">{matchLabel(item.similarity)}</span>
              <span>last seen {timeAgo(item.lastSeen, now)}</span>
            </p>
            <Link
              to={issuePath(source, item.id)}
              className="link break-words font-mono text-[14px] text-ink"
            >
              <RedactedText text={item.title} />
            </Link>
            {item.resolution ? (
              <p className="text-[13px] text-ink-soft">
                <span className="text-ok">Fixed before:</span> {item.resolution}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    );
  }

  return (
    <section aria-labelledby="similar-title" className="card p-5 sm:p-6">
      <h2 id="similar-title" className="text-[16px] text-ink">
        Similar issues
      </h2>
      {body}
    </section>
  );
}
