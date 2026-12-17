import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ErrorState } from "../dashboard/ErrorState";
import { aiApi, type AiConsent } from "../lib/endpoints";
import { dateTime } from "../lib/time";
import { AI_TEXT, CONSENT_ITEMS, consentComplete } from "./ai-logic";
import { Problem } from "./keys";

export const AI_ACCESS_KEY = ["me", "ai"] as const;

const ALL_TICKED: AiConsent = {
  adult: true,
  outsideRestrictedRegions: true,
  testDataOnly: true,
  googleMayUseData: true,
};

export function LiveAiPanel() {
  const queryClient = useQueryClient();
  const [ticked, setTicked] = useState<Partial<Record<keyof AiConsent, boolean>>>({});
  const query = useQuery({ queryKey: AI_ACCESS_KEY, queryFn: aiApi.access });
  const save = (data: Awaited<ReturnType<typeof aiApi.access>>) => {
    queryClient.setQueryData(AI_ACCESS_KEY, data);
    setTicked({});
  };
  const consent = useMutation({ mutationFn: () => aiApi.consent(ALL_TICKED), onSuccess: save });
  const withdraw = useMutation({ mutationFn: aiApi.withdraw, onSuccess: save });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (consentComplete(ticked)) consent.mutate();
  }

  return (
    <section aria-labelledby="settings-live-ai" className="card p-5 sm:p-6">
      <h2 id="settings-live-ai" className="text-[18px] text-ink">
        Live AI
      </h2>
      {query.isError ? (
        <div className="mt-4">
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : query.data ? (
        <>
          <p className="mt-1 text-[14px] text-ink-soft">{AI_TEXT[query.data.ai.status]}</p>
          {query.data.ai.status === "needs_consent" ? (
            <form onSubmit={onSubmit} className="mt-5">
              <fieldset>
                <legend className="text-[13px] text-ink-soft">Please confirm each point</legend>
                <div className="mt-2 grid gap-3">
                  {CONSENT_ITEMS.map(({ field, label }) => (
                    <label key={field} className="flex items-start gap-2 text-[14px] text-ink">
                      <input
                        type="checkbox"
                        checked={ticked[field] === true}
                        onChange={(event) =>
                          setTicked((current) => ({ ...current, [field]: event.target.checked }))
                        }
                        className="mt-1 size-4"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button
                type="submit"
                disabled={!consentComplete(ticked) || consent.isPending}
                className="btn btn-primary mt-5 disabled:opacity-50"
              >
                {consent.isPending ? "Saving…" : "Turn on live AI"}
              </button>
              {consent.isError ? <Problem error={consent.error} /> : null}
            </form>
          ) : null}
          {query.data.ai.consentAt ? (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <p className="text-[13px] text-ink-soft">
                You confirmed the terms {dateTime(query.data.ai.consentAt)}.
              </p>
              <button
                type="button"
                disabled={withdraw.isPending}
                onClick={() => withdraw.mutate()}
                className="btn btn-secondary"
              >
                {withdraw.isPending ? "Turning off…" : "Turn off live AI"}
              </button>
              {withdraw.isError ? <Problem error={withdraw.error} /> : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
