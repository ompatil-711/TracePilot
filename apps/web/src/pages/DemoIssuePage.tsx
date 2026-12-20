import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { isUnauthorized } from "../auth/auth-logic";
import { DemoGate } from "../dashboard/DemoGate";
import { ErrorState } from "../dashboard/ErrorState";
import { ExplainPanel } from "../dashboard/ExplainPanel";
import { Hint } from "../dashboard/Hint";
import { IssueActions } from "../dashboard/IssueActions";
import { IssueNotes } from "../dashboard/IssueNotes";
import { IssueTimeline } from "../dashboard/IssueTimeline";
import { SimilarIssues } from "../dashboard/SimilarIssues";
import { useSource } from "../dashboard/source";
import { demoProblem } from "../demo/demo-logic";
import { IssueDetailView } from "../issues/IssueDetailView";
import { ApiError } from "../lib/api";
import { useNow } from "../lib/use-now";

function Message({ children }: { children: ReactNode }) {
  return <div className="max-w-2xl text-[15px] text-ink-soft">{children}</div>;
}

export function IssueScreen() {
  const { issueId = "" } = useParams();
  const source = useSource();
  const now = useNow(30_000);

  const detail = useQuery({
    queryKey: [...source.key, "issue", issueId],
    queryFn: () => source.issue(issueId),
    retry: false,
  });

  let body: ReactNode;
  if (detail.isPending) {
    body = (
      <div aria-busy="true" aria-label="Loading the issue" className="grid gap-4">
        <div className="h-8 w-2/3 animate-pulse rounded-md bg-sheet-strong" />
        <div className="h-20 animate-pulse rounded-md bg-sheet" />
        <div className="h-64 animate-pulse rounded-lg bg-sheet" />
      </div>
    );
  } else if (detail.isError) {
    const error = detail.error;
    const missing = error instanceof ApiError && (error.status === 404 || error.status === 400);
    body =
      demoProblem(error).kind === "no-session" || isUnauthorized(error) ? (
        <ErrorState error={error} onRetry={() => void detail.refetch()} />
      ) : (
        <Message>
          <h1 className="text-[28px] text-ink">
            {missing ? "Issue not found" : "Could not load this issue"}
          </h1>
          <p role="alert" className="mt-3">
            {missing
              ? source.kind === "demo"
                ? "It may have been cleared by the nightly demo reset."
                : "It may have been deleted, or it belongs to another project."
              : demoProblem(error).message}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to={`${source.basePath}/issues`} className="btn btn-primary">
              See all issues
            </Link>
            {!missing ? (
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
    const { issue, timeline, notes } = detail.data;
    body = (
      <>
        <Hint id="issue">
          Secrets in this error were removed before it was stored. Try Resolve: if the error happens
          again, TracePilot reopens the issue by itself. On the checkout error, the AI explanation
          below cites an older fixed issue with the same cause.
        </Hint>
        <IssueDetailView
          detail={detail.data}
          now={now}
          actions={<IssueActions issue={issue} />}
          timeline={timeline ? <IssueTimeline timeline={timeline} now={now} /> : null}
          related={
            <>
              <ExplainPanel issueId={issue.id} now={now} />
              <SimilarIssues issueId={issue.id} now={now} />
            </>
          }
          notes={<IssueNotes issueId={issue.id} notes={notes ?? []} now={now} />}
        />
      </>
    );
  }

  return (
    <>
      <Link
        to={`${source.basePath}/issues`}
        className="link mb-8 inline-flex min-h-10 items-center text-[14px] text-ink-soft"
      >
        ← All issues
      </Link>
      {body}
    </>
  );
}

export function DemoIssuePage() {
  return (
    <section className="page py-10 sm:py-14">
      <DemoGate>
        <IssueScreen />
      </DemoGate>
    </section>
  );
}
