import { useState } from "react";
import type { StackFrame } from "../lib/endpoints";
import { firstAppFrame, groupFrames, location } from "./issue-format";

function FrameRow({ frame, crashed }: { frame: StackFrame; crashed: boolean }) {
  const app = frame.inApp === true;
  return (
    <li
      className={`grid gap-x-4 px-4 py-2 font-mono text-[13px] sm:grid-cols-[minmax(0,1fr)_auto] ${
        crashed ? "border-l-2 border-signal bg-signal-wash" : "border-l-2 border-transparent"
      }`}
    >
      <span className={`truncate ${app ? "text-ink" : "text-ink-soft"}`}>
        <span className="text-ink-soft">at </span>
        {frame.function ?? "<anonymous>"}
        {crashed ? (
          <span className="ml-2 rounded-full bg-signal px-2 py-px font-sans text-[11px] font-medium text-paper">
            crashed here
          </span>
        ) : null}
      </span>
      <span className="truncate text-ink-soft" title={frame.file}>
        {location(frame)}
      </span>
    </li>
  );
}

export function StackTrace({ frames }: { frames: StackFrame[] }) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const crashAt = firstAppFrame(frames);

  if (frames.length === 0) {
    return <p className="px-4 py-6 text-[14px] text-ink-soft">This event has no stack trace.</p>;
  }

  const toggle = (start: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(start)) next.delete(start);
      else next.add(start);
      return next;
    });

  return (
    <ol aria-label="Stack frames, most recent call first" className="divide-y divide-rule py-1">
      {groupFrames(frames).map((group) => {
        if (group.kind === "app") {
          return (
            <FrameRow key={group.index} frame={group.frame} crashed={group.index === crashAt} />
          );
        }
        const expanded = open.has(group.start);
        const count = group.frames.length;
        return (
          <li key={`hidden-${group.start}`}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggle(group.start)}
              className="min-h-9 w-full px-4 text-left text-[13px] text-ink-soft hover:bg-sheet-strong hover:text-ink"
            >
              {expanded ? "Hide" : "Show"} {count} library {count === 1 ? "frame" : "frames"}
            </button>
            {expanded ? (
              <ol className="divide-y divide-rule border-t border-rule">
                {group.frames.map((frame, offset) => (
                  <FrameRow key={group.start + offset} frame={frame} crashed={false} />
                ))}
              </ol>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
