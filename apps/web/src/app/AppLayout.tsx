import { NavLink, Outlet, useNavigate } from "react-router";
import { useIdleLogout } from "../auth/idle";
import { useLogout, useSession } from "../auth/session";
import { AppGate } from "./AppGate";

const TAB =
  "inline-flex h-8 items-center rounded-full px-3 text-[13px] transition-colors duration-150";
const tabClass = ({ isActive }: { isActive: boolean }) =>
  isActive
    ? `${TAB} bg-sheet-strong text-ink ring-1 ring-rule-strong`
    : `${TAB} text-ink-soft hover:bg-sheet hover:text-ink`;

function AccountBar() {
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  const user = session.data?.user;
  const initial = user?.email.charAt(0).toUpperCase() ?? "";

  useIdleLogout(() => {
    logout.mutate(undefined, {
      onSettled: () => void navigate("/login?reason=idle", { replace: true }),
    });
  });

  return (
    <div className="border-b border-rule bg-sheet/60">
      <div className="page flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-ok-wash text-[13px] font-medium text-ok ring-1 ring-ok/30"
          >
            {initial}
          </span>
          <p className="min-w-0 text-[13px] leading-tight">
            <span className="block text-ink-soft">Signed in as</span>
            <span className="block truncate text-ink">{user?.email}</span>
          </p>
          <span className="pill shrink-0 py-0.5 text-[12px]">
            {user?.role === "tester" ? "Tester" : "Owner"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <nav aria-label="Account" className="flex items-center gap-1">
            <NavLink to="/app" end className={tabClass}>
              Projects
            </NavLink>
            {user?.role === "owner" ? (
              <NavLink to="/app/admin" className={tabClass}>
                Admin
              </NavLink>
            ) : null}
          </nav>
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-rule-strong" />
          <button
            type="button"
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => void navigate("/login", { replace: true }),
              })
            }
            className="btn btn-secondary min-h-8 px-3 text-[13px] disabled:opacity-60"
          >
            {logout.isPending ? "Logging out…" : "Log out"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppLayout() {
  return (
    <AppGate>
      <AccountBar />
      <Outlet />
    </AppGate>
  );
}
