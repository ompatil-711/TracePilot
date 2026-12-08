import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { demoProblem } from "../demo/demo-logic";
import { demoApi } from "../lib/endpoints";
import { ServerStatus } from "../wake/ServerStatus";
import { useWake } from "../wake/WakeProvider";
import { demoSource, SourceContext } from "./source";

function Panel({ children }: { children: ReactNode }) {
  return <div className="max-w-2xl text-[15px] text-ink-soft">{children}</div>;
}

export function DemoGate({ children }: { children: ReactNode }) {
  const { phase } = useWake();
  const ready = phase === "ready";
  const queryClient = useQueryClient();

  const session = useQuery({
    queryKey: ["demo", "session"],
    queryFn: demoApi.session,
    enabled: ready,
    retry: false,
  });

  const start = useMutation({
    mutationFn: demoApi.startSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["demo"] }),
  });

  if (!ready) {
    return (
      <Panel>
        <div className="pill">
          <ServerStatus />
        </div>
        <p className="mt-4">
          The dashboard opens once the server is awake. The free server sleeps when idle, so this
          can take up to a minute.
        </p>
      </Panel>
    );
  }

  if (session.isPending) {
    return <Panel>Checking your demo session…</Panel>;
  }

  if (session.isError) {
    const problem = demoProblem(session.error);
    if (problem.kind !== "no-session") {
      return (
        <Panel>
          <p role="alert" className="text-signal">
            {problem.message}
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
    const startProblem = start.isError ? demoProblem(start.error) : null;
    return (
      <Panel>
        <h1 className="text-[28px] text-ink">See the dashboard</h1>
        <p className="mt-3">
          Start a demo session to explore the sample shop&apos;s issues. No sign-up; a session lasts
          one hour.
        </p>
        <button
          type="button"
          onClick={() => start.mutate()}
          disabled={start.isPending}
          className="btn btn-primary mt-6 disabled:opacity-60"
        >
          {start.isPending ? "Starting…" : "Start the demo"}
        </button>
        {startProblem ? (
          <p role="alert" className="mt-3 text-[14px] text-signal">
            {startProblem.kind === "rate-limited"
              ? "Too many demo sessions from your network. Please wait a while."
              : startProblem.message}
          </p>
        ) : null}
      </Panel>
    );
  }

  return <SourceContext value={demoSource}>{children}</SourceContext>;
}
