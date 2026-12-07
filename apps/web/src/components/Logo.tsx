import { useId } from "react";

export function Logo() {
  const gradient = useId();
  return (
    <span
      aria-hidden="true"
      className="grid size-7 shrink-0 place-items-center rounded-[9px] border border-rule bg-sheet-strong"
    >
      <svg viewBox="0 0 20 20" className="size-4" fill="none">
        <path
          d="M2 12h4l2-6 4 10 2-4h4"
          stroke={`url(#${gradient})`}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <defs>
          <linearGradient id={gradient} x1="2" y1="0" x2="18" y2="0" gradientUnits="userSpaceOnUse">
            <stop stopColor="#3dd6b5" />
            <stop offset="1" stopColor="#ff6b6b" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}
