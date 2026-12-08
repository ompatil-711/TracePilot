import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { demoProblem } from "../demo/demo-logic";
import { IssueDetailView } from "../issues/IssueDetailView";
import { ApiError } from "../lib/api";
import { demoApi } from "../lib/endpoints";
import { useNow } from "../lib/use-now";
import { ServerStatus } from "../wake/ServerStatus";
import { useWake } from "../wake/WakeProvider";

function Message({ children }: { children: ReactNode }) {
  return <div className="max-w-2xl text-[15px] text-ink-soft">{children}</div>;
}

export function DemoIssuePage() {
  const { issueId = "" } = useParams();
  const { phase } = useWake();
  const ready = phase === "ready";
  const now = useNow(30_000);

  const detail = useQuery({
    queryKey: ["demo", "issue", issueId],
    queryFn: () => demoApi.issue(issueId),
    enabled: ready,
    retry: false,
  });

  let body: ReactNode;
  if (!ready) {
    body = (
      <Message>
        <div className="pill">
          <ServerStatus />
        </div>
      </Message>
    );
  } else if (detail.isPending) {
    body = (
      <div aria-busy="true" aria-label="Loading the issue" className="grid gap-4">
        <div className="h-8 w-2/3 animate-pulse rounded-md bg-sheet-strong" />
        <div className="h-20 animate-pulse rounded-md bg-sheet" />
        <div className="h-64 animate-pulse rounded-lg bg-sheet" />
      </div>
    );
  } else if (detail.isError) {
    const error = detail.error;
    const problem = demoProblem(error);
    const missing = error instanceof ApiError && (error.status === 404 || error.status === 400);
    body = (
      <Message>
        <h1 className="text-[28px] text-ink">
          {missing ? "Issue not found" : "Could not load this issue"}
        </h1>
        <p role="alert" className="mt-3">
          {missing
            ? "It may have been cleared by the nightly demo reset."
            : problem.kind === "no-session"
              ? "Your demo session has ended."
              : problem.message}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/demo" className="btn btn-primary">
            {problem.kind === "no-session" ? "Start the demo" : "Back to the demo"}
          </Link>
          {!missing && problem.kind !== "no-session" ? (
            <button
              type="button"
              onClick={() => void detail.refetch()}
              className="btn btn-secondary"
            >
              Try again
            </button>
          ) : null}
        </div>
      </Message>
    );
  } else {
    body = <IssueDetailView detail={detail.data} now={now} />;
  }

  return (
    <section className="page py-12 sm:py-16">
      <Link
        to="/demo"
        className="link mb-8 inline-flex min-h-10 items-center text-[14px] text-ink-soft"
      >
        ← Back to the demo
      </Link>
      {body}
    </section>
  );
}
