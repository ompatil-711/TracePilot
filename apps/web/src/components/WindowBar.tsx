import type { ReactNode } from "react";

export function WindowBar({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="titlebar relative">
      <span aria-hidden="true" className="flex gap-2">
        <span className="size-3 rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.25)]" />
        <span className="size-3 rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.25)]" />
        <span className="size-3 rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.25)]" />
      </span>
      <span className="pointer-events-none absolute inset-x-24 truncate text-center text-[13px] font-medium text-ink-soft">
        {title}
      </span>
      {right && <span className="ml-auto">{right}</span>}
    </div>
  );
}
