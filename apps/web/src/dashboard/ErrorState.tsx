import { useQueryClient } from "@tanstack/react-query";
import { useContext } from "react";
import { Link, useLocation } from "react-router";
import { isUnauthorized, loginPath } from "../auth/auth-logic";
import { demoProblem } from "../demo/demo-logic";
import { SourceContext } from "./source";

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const source = useContext(SourceContext);
  const problem = demoProblem(error);
  const noSession = source?.kind !== "project" && problem.kind === "no-session";
  const loggedOut = source?.kind !== "demo" && isUnauthorized(error);

  if (loggedOut) {
    return (
      <div className="max-w-2xl">
        <p role="alert" className="text-[15px] text-signal">
          Your session has ended. Please log in again.
        </p>
        <Link
          to={loginPath(`${location.pathname}${location.search}`)}
          className="btn btn-secondary mt-4"
        >
          Log in
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <p role="alert" className="text-[15px] text-signal">
        {problem.message}
      </p>
      <button
        type="button"
        onClick={() =>
          noSession ? void queryClient.resetQueries({ queryKey: ["demo", "session"] }) : onRetry()
        }
        className="btn btn-secondary mt-4"
      >
        {noSession ? "Start a new session" : "Try again"}
      </button>
    </div>
  );
}
