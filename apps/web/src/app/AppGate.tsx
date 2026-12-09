import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { authProblem, loginPath } from "../auth/auth-logic";
import { useSession } from "../auth/session";
import { ServerStatus } from "../wake/ServerStatus";
import { useWake } from "../wake/WakeProvider";

function Panel({ children }: { children: ReactNode }) {
  return (
    <section className="page py-10 sm:py-14">
      <div className="max-w-2xl text-[15px] text-ink-soft">{children}</div>
    </section>
  );
}

export function AppGate({ children }: { children: ReactNode }) {
  const { phase } = useWake();
  const ready = phase === "ready";
  const location = useLocation();
  const session = useSession(ready);

  if (!ready) {
    return (
      <Panel>
        <div className="pill">
          <ServerStatus />
        </div>
        <p className="mt-4">
          Your projects open once the server is awake. The free server sleeps when idle, so this can
          take up to a minute.
        </p>
      </Panel>
    );
  }

  if (session.isPending) return <Panel>Checking your session…</Panel>;

  if (session.isError) {
    return (
      <Panel>
        <p role="alert" className="text-signal">
          {authProblem(session.error)}
        </p>
        <button
          type="button"
          onClick={() => void session.refetch()}
          className="btn btn-secondary mt-4"
        >
          Try again
        </button>
      </Panel>
    );
  }

  if (!session.data) {
    return <Navigate to={loginPath(`${location.pathname}${location.search}`)} replace />;
  }

  return <>{children}</>;
}
