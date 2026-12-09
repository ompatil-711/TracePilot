import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { DemoGate } from "../dashboard/DemoGate";
import { ErrorState } from "../dashboard/ErrorState";
import { Hint } from "../dashboard/Hint";
import {
  filtersFrom,
  filtersToParams,
  isFiltered,
  LEVEL_OPTIONS,
  SEARCH_MAX,
  SORT_LABELS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  toQuery,
  type IssueFilters,
} from "../dashboard/issue-filters";
import { levelDot, STATUS_CLASS } from "../dashboard/level";
import { Sparkline } from "../dashboard/Sparkline";
import { issuePath, useSource } from "../dashboard/source";
import { demoProblem } from "../demo/demo-logic";
import { RedactedText } from "../issues/RedactedText";
import type { ListIssue } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { useNow } from "../lib/use-now";

const SEARCH_DELAY_MS = 300;
const STATUS_LABELS = {
  open: "Open",
  resolved: "Resolved",
  ignored: "Ignored",
  all: "All statuses",
} as const;

const FIELD = "h-10 w-full rounded-md border border-rule-strong bg-paper px-3 text-[14px] text-ink";

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={id} className="text-[12px] text-ink-soft">
        {label}
      </label>
      {children}
    </div>
  );
}

function IssueRow({ issue, now }: { issue: ListIssue; now: number }) {
  const source = useSource();
  return (
    <li className="flex items-center gap-4 py-3">
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ${levelDot(issue.level)}`}
      />
      <div className="min-w-0 flex-1">
        <Link
          to={issuePath(source, issue.id)}
          className="block truncate font-mono text-[14px] text-ink hover:underline"
        >
          <RedactedText text={issue.title} />
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-soft">
          <span className={`rounded-full border px-2 py-px ${STATUS_CLASS[issue.status]}`}>
            {issue.status}
          </span>
          <span>{issue.level}</span>
          {issue.culprit ? <span className="font-mono">{issue.culprit}</span> : null}
          <span>last seen {timeAgo(issue.lastSeen, now)}</span>
        </p>
      </div>
      <span className="hidden sm:inline-flex">
        <Sparkline trend={issue.trend} />
      </span>
      <span className="w-14 shrink-0 text-right text-[14px] tabular-nums text-ink">
        {issue.eventCount.toLocaleString("en")}
        <span className="sr-only"> events in total</span>
      </span>
    </li>
  );
}

export function IssuesScreen() {
  const source = useSource();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const filters = filtersFrom(params);
  const query = toQuery(filters);

  const [search, setSearch] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (seenQ !== filters.q) {
    setSeenQ(filters.q);
    if (search.trim() !== filters.q) setSearch(filters.q);
  }
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function update(patch: Partial<IssueFilters>, replace = false) {
    setParams((previous) => filtersToParams({ ...filtersFrom(previous), ...patch }), {
      replace,
    });
  }

  function onSearch(value: string) {
    setSearch(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => update({ q: value }, true), SEARCH_DELAY_MS);
  }

  function clearFilters() {
    window.clearTimeout(timer.current);
    setSearch("");
    setParams(new URLSearchParams());
  }

  const stats = useQuery({ queryKey: [...source.key, "stats"], queryFn: source.stats });
  const list = useInfiniteQuery({
    queryKey: [...source.key, "issues", "list", query],
    queryFn: ({ pageParam }) => source.issues({ ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

  const releases = stats.data?.releases.map((release) => release.release) ?? [];
  if (filters.release && !releases.includes(filters.release)) releases.unshift(filters.release);
  const issues = list.data?.pages.flatMap((page) => page.issues) ?? [];
  const filtered = isFiltered(filters);

  return (
    <>
      <header className="mb-6">
        <p className="text-[13px] text-ink-soft">{source.name}</p>
        <h1 className="mt-1 text-[clamp(28px,3vw,36px)] text-ink">Issues</h1>
      </header>
      <Hint id="issues">
        Try searching for &ldquo;coupon&rdquo;, or sort by Most events. Filters live in the URL, so
        you can bookmark or share a view.
      </Hint>

      <form
        role="search"
        aria-label="Filter issues"
        onSubmit={(event) => event.preventDefault()}
        className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]"
      >
        <div className="col-span-2 md:col-span-1">
          <Field label="Search" id="issue-search">
            <input
              id="issue-search"
              type="search"
              value={search}
              maxLength={SEARCH_MAX}
              placeholder="Error text or function"
              onChange={(event) => onSearch(event.target.value)}
              className={FIELD}
            />
          </Field>
        </div>
        <Field label="Status" id="issue-status">
          <select
            id="issue-status"
            value={filters.status}
            onChange={(event) => update({ status: event.target.value as IssueFilters["status"] })}
            className={FIELD}
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Level" id="issue-level">
          <select
            id="issue-level"
            value={filters.level ?? ""}
            onChange={(event) =>
              update({ level: (event.target.value || null) as IssueFilters["level"] })
            }
            className={FIELD}
          >
            <option value="">All levels</option>
            {LEVEL_OPTIONS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Release" id="issue-release">
          <select
            id="issue-release"
            value={filters.release ?? ""}
            onChange={(event) => update({ release: event.target.value || null })}
            className={FIELD}
          >
            <option value="">All releases</option>
            {releases.map((release) => (
              <option key={release} value={release}>
                {release}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sort" id="issue-sort">
          <select
            id="issue-sort"
            value={filters.sort}
            onChange={(event) => update({ sort: event.target.value as IssueFilters["sort"] })}
            className={FIELD}
          >
            {SORT_OPTIONS.map((sort) => (
              <option key={sort} value={sort}>
                {SORT_LABELS[sort]}
              </option>
            ))}
          </select>
        </Field>
      </form>

      <div className="mt-4 flex min-h-9 items-center justify-between gap-3">
        <p aria-live="polite" className="text-[13px] text-ink-soft">
          {list.isPending
            ? "Loading issues…"
            : list.isError
              ? ""
              : `${issues.length} ${issues.length === 1 ? "issue" : "issues"} shown${
                  list.hasNextPage ? ", more to load" : ""
                }`}
        </p>
        {filtered ? (
          <button type="button" onClick={clearFilters} className="btn btn-secondary">
            Clear filters
          </button>
        ) : null}
      </div>

      <section aria-label="Issue list" className="card mt-3 px-5 sm:px-6">
        {list.isPending ? (
          <div aria-busy="true" aria-label="Loading issues" className="grid gap-3 py-5">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 animate-pulse rounded-md bg-sheet-strong" />
            ))}
          </div>
        ) : list.isError && issues.length === 0 ? (
          <div className="py-6">
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          </div>
        ) : issues.length === 0 ? (
          <div className="py-8 text-[15px] text-ink-soft">
            {filtered ? (
              <p>No issues match these filters.</p>
            ) : source.kind === "project" ? (
              <p>
                No open issues. Send an error with the Node SDK and it shows up here; API keys are
                in{" "}
                <Link to={`${source.basePath}/settings`} className="text-ink underline">
                  Settings
                </Link>
                .
              </p>
            ) : (
              <p>
                No open issues.{" "}
                <Link to={source.basePath} className="text-ink underline">
                  Break the shop
                </Link>{" "}
                to make some.
              </p>
            )}
          </div>
        ) : (
          <ul
            aria-busy={list.isPlaceholderData}
            className={`divide-y divide-rule transition-opacity ${
              list.isPlaceholderData ? "opacity-60" : ""
            }`}
          >
            {issues.map((issue) => (
              <IssueRow key={issue.id} issue={issue} now={now} />
            ))}
          </ul>
        )}
      </section>

      {list.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            className="btn btn-secondary"
          >
            {list.isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}
      {list.isFetchNextPageError ? (
        <p role="alert" className="mt-3 text-center text-[14px] text-signal">
          {demoProblem(list.error).message}
        </p>
      ) : null}
    </>
  );
}

export function DemoIssuesPage() {
  return (
    <section className="page py-10 sm:py-14">
      <DemoGate>
        <IssuesScreen />
      </DemoGate>
    </section>
  );
}
