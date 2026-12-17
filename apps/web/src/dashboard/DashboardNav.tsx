import { NavLink } from "react-router";

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center border-b-2 px-1 text-[14px] whitespace-nowrap transition-colors duration-150 ${
    isActive
      ? "border-ok text-ink"
      : "border-transparent text-ink-soft hover:border-rule-strong hover:text-ink"
  }`;

export interface DashboardTab {
  to: string;
  label: string;
  end?: boolean;
}

export function DashboardNav({ label, tabs }: { label: string; tabs: readonly DashboardTab[] }) {
  return (
    <div className="border-b border-rule">
      <nav aria-label={label} className="page flex gap-6 overflow-x-auto">
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end} className={tabClass}>
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
