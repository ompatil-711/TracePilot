import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { IssueNote } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { actionProblem, noteAuthor, noteProblem } from "./issue-logic";
import { useSource } from "./source";

export function IssueNotes({
  issueId,
  notes,
  now,
}: {
  issueId: string;
  notes: IssueNote[];
  now: number;
}) {
  const source = useSource();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);

  const add = useMutation({
    mutationFn: (body: string) => source.addNote(issueId, body),
    onSuccess: async () => {
      setText("");
      setTouched(false);
      await queryClient.invalidateQueries({ queryKey: [...source.key, "issue", issueId] });
    },
  });

  const problem = noteProblem(text, source.noteMax);
  const shownProblem = touched ? problem : null;

  return (
    <section aria-labelledby="notes-title" className="card p-5 sm:p-6">
      <h2 id="notes-title" className="text-[16px] text-ink">
        Notes <span className="text-ink-soft tabular-nums">({notes.length})</span>
      </h2>
      {notes.length === 0 ? (
        <p className="mt-3 text-[14px] text-ink-soft">No notes yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-rule">
          {notes.map((note) => (
            <li key={note.id} className="grid gap-1 py-3">
              <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft">
                <span className="text-ink">{noteAuthor(note)}</span>
                {note.kind === "resolution" ? (
                  <span className="rounded-full border border-ok/40 bg-ok-wash px-2 py-px text-ok">
                    resolution
                  </span>
                ) : null}
                <time dateTime={note.createdAt}>{timeAgo(note.createdAt, now)}</time>
              </p>
              <p className="whitespace-pre-wrap break-words text-[14px] text-ink">{note.body}</p>
            </li>
          ))}
        </ol>
      )}

      {source.canAct ? (
        <form
          aria-label="New note"
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (!problem) add.mutate(text.trim());
          }}
          className="mt-4 grid gap-2 border-t border-rule pt-4"
        >
          <label htmlFor="note-body" className="text-[14px] text-ink">
            Add a note
          </label>
          {source.notesNotice ? (
            <p id="note-notice" className="text-[12px] text-ink-soft">
              {source.notesNotice}
            </p>
          ) : null}
          <textarea
            id="note-body"
            value={text}
            rows={3}
            maxLength={source.noteMax}
            aria-describedby={`${source.notesNotice ? "note-notice " : ""}note-help`}
            aria-invalid={shownProblem ? true : undefined}
            onChange={(event) => setText(event.target.value)}
            className="w-full rounded-md border border-rule-strong bg-paper px-3 py-2 text-[14px] text-ink"
          />
          <p
            id="note-help"
            className={`text-[12px] ${shownProblem ? "text-signal" : "text-ink-soft"}`}
          >
            {shownProblem ?? `${text.trim().length} / ${source.noteMax} characters`}
          </p>
          <div>
            <button
              type="submit"
              disabled={add.isPending}
              className="btn btn-secondary disabled:opacity-60"
            >
              {add.isPending ? "Saving…" : "Add note"}
            </button>
          </div>
          {add.isError ? (
            <p role="alert" className="text-[14px] text-signal">
              {actionProblem(add.error)}
            </p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
