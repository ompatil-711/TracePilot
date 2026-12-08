import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { DemoIssues } from "../demo/DemoIssues";
import { ScenarioCard } from "../demo/ScenarioCard";
import { demoProblem, takeBaseline, type Baseline } from "../demo/demo-logic";
import { demoApi, type DemoSession, type TriggerResult } from "../lib/endpoints";
import { ServerStatus } from "../wake/ServerStatus";
import { useWake } from "../wake/WakeProvider";

const WATCH_MS = 15_000;
const POLL_MS = 1_500;

const sessionKey = ["demo", "session"] as const;
const issuesKey = ["demo", "issues"] as const;

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function Intro({ children }: { children?: ReactNode }) {
  return (
    <div className="max-w-3xl">
      <div className="pill">
        <ServerStatus />
      </div>
      <h1 className="hero-title mt-6 text-[clamp(36px,4.4vw,56px)] leading-[1.05]">Guided demo</h1>
      <p className="mt-4 max-w-2xl text-[17px] text-ink-soft">
        Break a sample shop on purpose and watch the errors arrive as issues. Each button sends real
        events through the TracePilot Node SDK, the API, the queue and the worker.
      </p>
      {children}
    </div>
  );
}

export function DemoPage() {
  const { phase } = useWake();
  const ready = phase === "ready";
  const queryClient = useQueryClient();

  const session = useQuery({
    queryKey: sessionKey,
    queryFn: demoApi.session,
    enabled: ready,
    retry: false,
  });

  const start = useMutation({
    mutationFn: demoApi.startSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["demo"] }),
  });

  let body: ReactNode = null;
  if (!ready) {
    body = (
      <p className="mt-8 text-[15px] text-ink-soft">
        The demo opens once the server is awake. The free server sleeps when idle, so this can take
        up to a minute.
      </p>
    );
  } else if (session.isPending) {
    body = <p className="mt-8 text-[15px] text-ink-soft">Checking your demo session…</p>;
  } else if (session.isError) {
    const problem = demoProblem(session.error);
    const startProblem = start.isError ? demoProblem(start.error) : null;
    body =
      problem.kind === "no-session" ? (
        <div className="mt-8">
          <button
            type="button"
            onClick={() => start.mutate()}
            disabled={start.isPending}
            className="btn btn-primary disabled:opacity-60"
          >
            {start.isPending ? "Starting…" : "Start the demo"}
          </button>
          <p className="mt-3 text-[14px] text-ink-soft">
            No sign-up. A session lasts one hour and gives you ten runs every ten minutes.
          </p>
          {startProblem ? (
            <p role="alert" className="mt-3 text-[14px] text-signal">
              {startProblem.kind === "rate-limited"
                ? "Too many demo sessions from your network. Please wait a while."
                : startProblem.message}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[15px] text-signal">
            {problem.message}
          </p>
          <button
            type="button"
            onClick={() => void session.refetch()}
            className="btn btn-secondary"
          >
            Try again
          </button>
        </div>
      );
  }

  return (
    <section className="page py-16 sm:py-20">
      <Intro>{body}</Intro>
      {ready && session.data ? <DemoRunning session={session.data} /> : null}
    </section>
  );
}

function DemoRunning({ session }: { session: DemoSession }) {
  const queryClient = useQueryClient();
  const [watchRound, setWatchRound] = useState(0);
  const [watching, setWatching] = useState(false);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [results, setResults] = useState<Record<string, TriggerResult>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow(watching ? 1000 : 30_000);

  useEffect(() => {
    if (watchRound === 0) return;
    const timer = setTimeout(() => setWatching(false), WATCH_MS);
    return () => clearTimeout(timer);
  }, [watchRound]);

  const scenarios = useQuery({
    queryKey: ["demo", "scenarios"],
    queryFn: demoApi.scenarios,
    staleTime: Infinity,
  });

  const issues = useQuery({
    queryKey: issuesKey,
    queryFn: demoApi.issues,
    refetchInterval: watching ? POLL_MS : false,
  });

  const trigger = useMutation({
    mutationFn: demoApi.trigger,
    onMutate: () => {
      setProblem(null);
      setBaseline(takeBaseline(issues.data?.issues));
    },
    onSuccess: (result, id) => {
      setResults((current) => ({ ...current, [id]: result }));
      setWatching(true);
      setWatchRound((round) => round + 1);
      void queryClient.invalidateQueries({ queryKey: issuesKey });
    },
    onError: (error) => {
      const found = demoProblem(error);
      setProblem(found.message);
      if (found.kind === "no-session") void queryClient.invalidateQueries({ queryKey: sessionKey });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionKey }),
  });

  const end = useMutation({
    mutationFn: demoApi.endSession,
    onSettled: () => queryClient.resetQueries({ queryKey: ["demo"] }),
  });

  const left = session.triggersLeft;
  const outOfRuns = left === 0;
  const endsAt = new Date(session.expiresAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="mt-12 grid gap-8">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-rule py-4 text-[14px] text-ink-soft">
        <p aria-live="polite">
          <span className="tabular-nums text-ink">{left ?? "?"}</span> of 10 runs left
        </p>
        <p>Session ends at {endsAt}</p>
        <button
          type="button"
          onClick={() => end.mutate()}
          disabled={end.isPending}
          className="link ml-auto min-h-10 text-ink-soft hover:text-ink"
        >
          End demo
        </button>
      </div>

      <p className="text-[14px] text-ink-soft">
        Everyone who opens the demo shares one sample shop, so you may see other visitors&apos;
        errors too. It resets every night at 03:00 UTC.
      </p>

      {problem ? (
        <p
          role="alert"
          className="rounded-md border border-signal/40 bg-signal-wash px-4 py-3 text-[14px] text-ink"
        >
          {problem}
        </p>
      ) : outOfRuns ? (
        <p
          role="status"
          className="rounded-md border border-warn/40 px-4 py-3 text-[14px] text-ink"
        >
          You have used all ten runs. More open up within ten minutes.
        </p>
      ) : null}

      <section aria-labelledby="demo-scenarios">
        <h2 id="demo-scenarios" className="text-[22px] text-ink">
          Try these in order
        </h2>
        {scenarios.isPending ? (
          <p className="mt-4 text-[14px] text-ink-soft">Loading scenarios…</p>
        ) : scenarios.isError ? (
          <p role="alert" className="mt-4 text-[14px] text-signal">
            {demoProblem(scenarios.error).message}
          </p>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {scenarios.data.scenarios.map((scenario, index) => (
              <ScenarioCard
                key={scenario.id}
                scenario={scenario}
                step={index + 1}
                running={trigger.isPending && trigger.variables === scenario.id}
                disabled={trigger.isPending || outOfRuns}
                result={results[scenario.id]}
                onRun={() => trigger.mutate(scenario.id)}
              />
            ))}
          </div>
        )}
      </section>

      <DemoIssues
        issues={issues.data?.issues}
        loading={issues.isPending}
        error={issues.isError ? demoProblem(issues.error).message : null}
        baseline={baseline}
        watching={watching}
        now={now}
        onRetry={() => void issues.refetch()}
      />
    </div>
  );
}
