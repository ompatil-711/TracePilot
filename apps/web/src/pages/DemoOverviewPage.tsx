import { useQuery } from "@tanstack/react-query";
import { DemoGate } from "../dashboard/DemoGate";
import { ErrorState } from "../dashboard/ErrorState";
import { Hint } from "../dashboard/Hint";
import { OverviewView } from "../dashboard/OverviewView";
import { useSource } from "../dashboard/source";
import { useNow } from "../lib/use-now";

const NOISIEST = { status: "open", sort: "events", limit: 5 } as const;

export function OverviewScreen() {
  const source = useSource();
  const now = useNow(30_000);
  const stats = useQuery({ queryKey: [...source.key, "stats"], queryFn: source.stats });
  const noisiest = useQuery({
    queryKey: [...source.key, "issues", NOISIEST],
    queryFn: () => source.issues(NOISIEST),
  });

  return (
    <>
      <header className="mb-8">
        <p className="text-[13px] text-ink-soft">
          {source.kind === "demo" ? `${source.name} · last 7 days` : "Last 7 days"}
        </p>
        <h1 className="mt-1 text-[clamp(28px,3vw,36px)] text-ink">Overview</h1>
      </header>
      <Hint id="overview">
        This is a sample shop that breaks on purpose. Open one of the noisiest issues to see its
        stack trace, or use the Issues tab to search and filter all of them.
      </Hint>
      {stats.isPending ? (
        <div aria-busy="true" aria-label="Loading the overview" className="grid gap-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((tile) => (
              <div key={tile} className="h-24 animate-pulse rounded-lg bg-sheet" />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-lg bg-sheet" />
        </div>
      ) : stats.isError ? (
        <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
      ) : (
        <OverviewView
          stats={stats.data}
          noisiest={noisiest.data?.issues}
          noisiestError={noisiest.isError ? noisiest.error : null}
          onRetryNoisiest={() => void noisiest.refetch()}
          now={now}
        />
      )}
    </>
  );
}

export function DemoOverviewPage() {
  return (
    <section className="page py-10 sm:py-14">
      <DemoGate>
        <OverviewScreen />
      </DemoGate>
    </section>
  );
}
