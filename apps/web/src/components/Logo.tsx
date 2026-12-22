export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      strokeWidth="1.6"
      strokeLinejoin="round"
    >
      <path className="fill-ink stroke-ink" d="M16 3.2 29.2 9.8V13L16 8.8 2.8 13V9.8Z" />
      <path className="fill-ok stroke-ok" d="M13 14 16 13 19 14 18 20.5H14Z" />
      <circle className="fill-ok" cx="16" cy="27" r="3.1" />
    </svg>
  );
}

export function LogoTile({ className = "size-12" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-[24%] border border-rule-strong bg-sheet-strong ${className}`}
    >
      <LogoMark className="size-[64%]" />
    </span>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5 text-[18px] font-semibold tracking-tight text-ink">
      <LogoMark />
      TracePilot
    </span>
  );
}
