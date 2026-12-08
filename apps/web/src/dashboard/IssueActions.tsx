import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Issue, IssueDetail, StatusChange } from "../lib/endpoints";
import { actionProblem, noteProblem, statusActions, type StatusAction } from "./issue-logic";
import { useSource } from "./source";

export function IssueActions({ issue }: { issue: Issue }) {
  const source = useSource();
  const queryClient = useQueryClient();
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState("");
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (resolving) noteRef.current?.focus();
  }, [resolving]);

  const change = useMutation({
    mutationFn: ({ change }: { change: StatusChange; action: StatusAction }) =>
      source.setStatus(issue.id, change),
    onSuccess: async (result, { action }) => {
      queryClient.setQueryData<IssueDetail>([...source.key, "issue", issue.id], (old) =>
        old ? { ...old, issue: result.issue } : old,
      );
      setResolving(false);
      setNote("");
      setDone(action.done);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [...source.key, "issue", issue.id] }),
        queryClient.invalidateQueries({ queryKey: [...source.key, "issues"] }),
        queryClient.invalidateQueries({ queryKey: [...source.key, "stats"] }),
      ]);
    },
  });

  if (!source.canAct) return null;

  const actions = statusActions(issue.status);
  const problem = noteProblem(note, source.noteMax, true);

  function run(action: StatusAction) {
    if (action.status === "resolved") {
      setDone("");
      change.reset();
      setResolving(true);
      return;
    }
    setDone("");
    change.mutate({ change: { status: action.status }, action });
  }

  function confirmResolve(action: StatusAction) {
    if (problem) return;
    const body = note.trim();
    change.mutate({
      change: body ? { status: "resolved", note: body } : { status: "resolved" },
      action,
    });
  }

  const resolveAction = actions.find((action) => action.status === "resolved");

  return (
    <div className="grid gap-3">
      {resolving && resolveAction ? (
        <form
          aria-label="Resolve this issue"
          onSubmit={(event) => {
            event.preventDefault();
            confirmResolve(resolveAction);
          }}
          className="card grid max-w-xl gap-3 p-4"
        >
          <label htmlFor="resolution-note" className="text-[14px] text-ink">
            How was it fixed? <span className="text-ink-soft">(optional)</span>
          </label>
          <textarea
            id="resolution-note"
            ref={noteRef}
            value={note}
            rows={3}
            maxLength={source.noteMax}
            aria-describedby="resolution-help"
            aria-invalid={problem ? true : undefined}
            onChange={(event) => setNote(event.target.value)}
            className="w-full rounded-md border border-rule-strong bg-paper px-3 py-2 text-[14px] text-ink"
          />
          <p id="resolution-help" className="text-[12px] text-ink-soft">
            {problem ?? `${note.trim().length} / ${source.noteMax} characters`}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={change.isPending || problem !== null}
              className="btn btn-primary disabled:opacity-60"
            >
              {change.isPending ? "Saving…" : "Mark resolved"}
            </button>
            <button type="button" onClick={() => setResolving(false)} className="btn btn-secondary">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3">
          {actions.map((action) => (
            <button
              key={action.status}
              type="button"
              disabled={change.isPending}
              onClick={() => run(action)}
              className={`btn ${action.status === "resolved" ? "btn-primary" : "btn-secondary"} disabled:opacity-60`}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
      <p aria-live="polite" className="text-[14px] text-ink-soft empty:hidden">
        {done}
      </p>
      {change.isError ? (
        <p role="alert" className="text-[14px] text-signal">
          {actionProblem(change.error)}
        </p>
      ) : null}
    </div>
  );
}
