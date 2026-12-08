import { useState, type ReactNode } from "react";
import { hideHint, readHidden, type HintId } from "./hints";
import { useSource } from "./source";

export function Hint({ id, children }: { id: HintId; children: ReactNode }) {
  const source = useSource();
  const [hidden, setHidden] = useState(() => readHidden().has(id));
  if (!source.hints || hidden) return null;

  return (
    <aside
      aria-label="Tip"
      className="mb-6 flex items-start gap-3 rounded-lg border border-rule-strong bg-sheet px-4 py-3 text-[14px] text-ink-soft"
    >
      <span className="shrink-0 rounded-full bg-sheet-strong px-2 py-px text-[12px] font-medium text-ink">
        Tip
      </span>
      <p className="min-w-0 flex-1">{children}</p>
      <button
        type="button"
        onClick={() => {
          hideHint(id);
          setHidden(true);
        }}
        className="link shrink-0 text-[13px] text-ink-soft"
      >
        Got it
      </button>
    </aside>
  );
}
