import { useQueryClient } from "@tanstack/react-query";
import { demoProblem } from "../demo/demo-logic";

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const queryClient = useQueryClient();
  const problem = demoProblem(error);
  const noSession = problem.kind === "no-session";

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
