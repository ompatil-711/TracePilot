import { NavLink, Outlet, useNavigate } from "react-router";
import { useLogout, useSession } from "../auth/session";
import { AppGate } from "./AppGate";

function AccountBar() {
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  const user = session.data?.user;

  return (
    <div className="border-b border-rule">
      <div className="page flex min-h-12 flex-wrap items-center justify-between gap-3 text-[13px] text-ink-soft">
        <p>
          Signed in as <span className="text-ink">{user?.email}</span>
          {user?.role === "tester" ? <span className="ml-2 pill">Tester</span> : null}
        </p>
        <div className="flex items-center gap-5">
          {user?.role === "owner" ? (
            <NavLink to="/app/admin" className="link text-[13px] text-ink-soft">
              Admin
            </NavLink>
          ) : null}
          <button
            type="button"
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => void navigate("/login", { replace: true }),
              })
            }
            className="link text-[13px] text-ink-soft disabled:opacity-60"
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
