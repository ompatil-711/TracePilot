import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import type { ExplainState, ExplanationView } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { actionProblem, explainBlocker } from "./issue-logic";
import { issuePath, useSource } from "./source";

const CONFIDENCE_CLASS = {
  low: "border-warn/40 text-warn",
  medium: "border-rule-strong text-ink",
  high: "border-ok/40 bg-ok-wash text-ok",
} as const;

function Answer({ view, now }: { view: ExplanationView; now: number }) {
  const source = useSource();
  const { explanation } = view;
  return (
    <div className="mt-4 grid gap-4 text-[14px]">
      {explanation.basis === "generic" ? (
        <p className="rounded-md border border-rule bg-sheet px-3 py-2 text-[13px] text-ink-soft">
          No similar past issue was found in this project, so these are generic checks.
        </p>
      ) : null}
      <p className="text-[15px] text-ink">{explanation.summary}</p>
      <div>
        <h3 className="text-[13px] text-ink-soft">Likely cause</h3>
        <p className="mt-1 text-ink">{explanation.likelyCause}</p>
      </div>
      <div>
        <h3 className="text-[13px] text-ink-soft">
          {explanation.basis === "generic" ? "Generic checks" : "What to try"}
        </h3>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-ink">
          {explanation.suggestedFixes.map((fix, index) => (
            <li key={index}>{fix}</li>
          ))}
        </ol>
      </div>
      {explanation.citations.length > 0 ? (
        <div>
          <h3 className="text-[13px] text-ink-soft">Based on past issues</h3>
          <ul className="mt-1 grid gap-2">
            {explanation.citations.map((citation) => (
              <li key={citation.issueId}>
                <Link
                  to={issuePath(source, citation.issueId)}
                  className="link break-words font-mono text-[13px] text-ink"
                >
                  {citation.title}
                </Link>
                <p className="text-[13px] text-ink-soft">{citation.why}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft">
        {view.pregenerated ? (
          <span className="rounded-full border border-rule-strong bg-sheet px-2 py-px text-ink">
            Pre-generated
          </span>
        ) : null}
        <span
          className={`rounded-full border px-2 py-px ${CONFIDENCE_CLASS[explanation.confidence]}`}
        >
          {explanation.confidence} confidence
        </span>
        <span>
          {view.pregenerated
            ? `Made once with ${view.model} for the demo; visitors never trigger an AI call.`
            : `AI answer from ${view.model}, ${timeAgo(view.createdAt, now)}.`}{" "}
          It can be wrong: check before you act on it.
        </span>
      </p>
    </div>
  );
}

export function ExplainPanel({ issueId, now }: { issueId: string; now: number }) {
  const source = useSource();
  const queryClient = useQueryClient();
  const { explainState, explain } = source;
  const key = [...source.key, "issue", issueId, "explain"];

  const current = useQuery({
    queryKey: key,
    queryFn: () =>
      explainState ? explainState(issueId) : Promise.resolve<ExplainState | null>(null),
    enabled: Boolean(explainState),
    retry: false,
  });

  const ask = useMutation({
    mutationFn: () => {
      if (!explain) throw new Error("Explain is not available here");
      return explain(issueId);
    },
    onSuccess: (result) => {
      queryClient.setQueryData<ExplainState | null>(key, (old) => ({
        availability: old?.availability ?? "available",
        explanation: result.explanation,
        stale: false,
      }));
    },
  });

  if (!explainState) return null;

  let body;
  if (current.isPending) {
    body = <div aria-busy="true" className="mt-4 h-16 animate-pulse rounded-md bg-sheet" />;
  } else if (current.isError || !current.data) {
    body = (
      <p className="mt-3 text-[14px] text-ink-soft">
        Could not load the AI panel.{" "}
        <button type="button" className="link" onClick={() => void current.refetch()}>
          Try again
        </button>
      </p>
    );
  } else {
    const { availability, explanation, stale } = current.data;
    const blocker = explainBlocker(availability);
    const canAsk = !blocker && source.canAct && Boolean(explain);
    body = (
      <>
        {explanation ? <Answer view={explanation} now={now} /> : null}
        {!explanation && blocker ? (
          <p className="mt-3 text-[14px] text-ink-soft">{blocker}</p>
        ) : null}
        {!explanation && !blocker ? (
          <p className="mt-3 text-[14px] text-ink-soft">
            {source.canAct
              ? "Ask the AI what this error means and how to fix it. It reads this error and similar past issues of this project, with secrets already removed."
              : "No AI answer yet. A project member can ask for one."}
          </p>
        ) : null}
        {explanation && stale ? (
          <p className="mt-4 text-[13px] text-warn">
            This issue or its similar issues changed after this answer.
          </p>
        ) : null}
        {canAsk && (!explanation || stale) ? (
          <div className="mt-4">
            <button
              type="button"
              className="btn btn-primary"
              disabled={ask.isPending}
              onClick={() => ask.mutate()}
            >
              {ask.isPending ? "Asking the AI…" : explanation ? "Explain again" : "Explain with AI"}
            </button>
          </div>
        ) : null}
        {ask.isError ? (
          <p role="alert" className="mt-3 text-[14px] text-signal">
            {actionProblem(ask.error)}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <section aria-labelledby="explain-title" className="card p-5 sm:p-6">
      <h2 id="explain-title" className="text-[16px] text-ink">
        AI explanation
      </h2>
      {body}
    </section>
  );
}
