import { Outlet } from "react-router";
import { DashboardNav } from "./DashboardNav";

const DEMO_TABS = [
  { to: "/demo", label: "Break the shop", end: true },
  { to: "/demo/overview", label: "Overview" },
  { to: "/demo/issues", label: "Issues" },
] as const;

export function DemoLayout() {
  return (
    <>
      <DashboardNav label="Demo" tabs={DEMO_TABS} />
      <Outlet />
    </>
  );
}
