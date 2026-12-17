import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Problem } from "../app/keys";
import { useSession } from "../auth/session";
import { ErrorState } from "../dashboard/ErrorState";
import {
  adminApi,
  type AdminInvite,
  type AdminSwitch,
  type AdminTester,
  type CreatedInvite,
} from "../lib/endpoints";
import { dateTime, timeAgo } from "../lib/time";
import { useNow } from "../lib/use-now";
import {
  INVITE_DAYS,
  inviteMessage,
  queueHealth,
  SWITCH_TEXT,
  testerAiText,
  usedPercent,
} from "./admin-logic";

const LIVE_MS = 15_000;
const SMALL = "min-h-9 px-3 text-[13px] disabled:opacity-60";

function Panel({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const id = `admin-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="card min-w-0 p-5 sm:p-6">
      <h2 id={id} className="text-[18px] text-ink">
        {title}
      </h2>
      <p className="mt-1 text-[14px] text-ink-soft">{lead}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <div aria-busy="true" className="h-16 animate-pulse rounded-md bg-sheet-strong" />;
}

function SwitchRow({ item }: { item: AdminSwitch }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const text = SWITCH_TEXT[item.name];

  const change = useMutation({
    mutationFn: (enabled: boolean) => adminApi.setSwitch(item.name, enabled),
    onSuccess: () => {
      setConfirming(false);
      return queryClient.invalidateQueries({ queryKey: ["admin", "switches"] });
    },
  });

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] text-ink">{text.label}</p>
          <p className={`mt-0.5 text-[13px] ${item.enabled ? "text-ok" : "text-signal"}`}>
            {item.enabled ? "On" : item.locked ? "Off in the server settings" : "Off"}
          </p>
        </div>
        {item.locked || confirming ? null : (
          <button
            type="button"
            disabled={change.isPending}
            aria-label={`Turn ${item.enabled ? "off" : "on"} ${text.label.toLowerCase()}`}
            onClick={() => (item.enabled ? setConfirming(true) : change.mutate(true))}
            className={`btn ${item.enabled ? "btn-danger" : "btn-secondary"} ${SMALL}`}
          >
            {item.enabled ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
      {confirming && item.enabled ? (
        <div
          role="group"
          aria-label={`Turn off ${text.label.toLowerCase()}`}
          className="mt-3 rounded-md border border-signal/40 p-3"
        >
          <p className="text-[13px] text-ink">{text.whenOff}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={change.isPending}
              onClick={() => change.mutate(false)}
              className={`btn btn-danger ${SMALL}`}
            >
              Yes, turn it off
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={`btn btn-secondary ${SMALL}`}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {change.isError ? <Problem error={change.error} /> : null}
    </li>
  );
}

function Switches() {
  const query = useQuery({ queryKey: ["admin", "switches"], queryFn: adminApi.switches });
  return (
    <Panel title="Off switches" lead="They work at once, without a restart.">
      <Loaded query={query}>
        {({ switches }) => (
          <ul className="divide-y divide-rule">
            {switches.map((item) => (
              <SwitchRow key={item.name} item={item} />
            ))}
          </ul>
        )}
      </Loaded>
    </Panel>
  );
}

function UsageBar({ name, events, limit }: { name: string; events: number; limit: number }) {
  const percent = usedPercent(events, limit);
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-[14px]">
        <span className="min-w-0 truncate text-ink">{name}</span>
        <span className="shrink-0 tabular-nums text-ink-soft">
          {events.toLocaleString("en")} of {limit.toLocaleString("en")}
        </span>
      </div>
      <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-sheet-strong">
        <div
          className={`h-full rounded-full ${percent >= 90 ? "bg-signal" : "bg-ok"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </li>
  );
}

function Usage() {
  const query = useQuery({
    queryKey: ["admin", "usage"],
    queryFn: adminApi.usage,
    refetchInterval: LIVE_MS,
  });
  return (
    <Panel title="Usage today" lead="Events accepted since midnight UTC, against the daily limit.">
      <Loaded query={query}>
        {({ testers, projects }) => (
          <ul className="grid gap-4">
            <UsageBar name="All testers together" {...testers} />
            {projects.map((project) => (
              <UsageBar
                key={project.id}
                name={project.name}
                events={project.events}
                limit={project.limit}
              />
            ))}
          </ul>
        )}
      </Loaded>
    </Panel>
  );
}

function Queue() {
  const now = useNow(30_000);
  const query = useQuery({
    queryKey: ["admin", "queue"],
    queryFn: adminApi.queue,
    refetchInterval: LIVE_MS,
  });
  return (
    <Panel
      title="Event queue"
      lead="Events waiting for the worker. Failed jobs are kept for 7 days."
    >
      <Loaded query={query}>
        {({ counts, failed }) => {
          const health = queueHealth(counts);
          return (
            <>
              <p className={`text-[15px] ${health.ok ? "text-ok" : "text-signal"}`}>
                {health.text}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {(["waiting", "active", "delayed", "failed"] as const).map((name) => (
                  <div key={name}>
                    <dt className="text-[13px] capitalize text-ink-soft">{name}</dt>
                    <dd className="mt-0.5 text-[20px] tabular-nums text-ink">{counts[name]}</dd>
                  </div>
                ))}
              </dl>
              {failed.length > 0 ? (
                <ul
                  aria-label="Failed jobs"
                  className="mt-5 divide-y divide-rule border-t border-rule"
                >
                  {failed.map((job, index) => (
                    <li key={job.id ?? index} className="py-3 text-[13px]">
                      <p className="break-words font-mono text-ink">{job.reason}</p>
                      <p className="mt-1 text-ink-soft">
                        {job.attempts} {job.attempts === 1 ? "try" : "tries"}
                        {job.failedAt ? ` · ${timeAgo(job.failedAt, now)}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function InviteReveal({ created, onDone }: { created: CreatedInvite; onDone: () => void }) {
  const [copied, setCopied] = useState<"code" | "message" | null>(null);

  async function copy(what: "code" | "message") {
    try {
      await navigator.clipboard.writeText(
        what === "code" ? created.code : inviteMessage(window.location.origin, created.code),
      );
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div
      role="region"
      aria-label="New invite"
      className="rounded-lg border border-ok/50 bg-ok-wash p-4"
    >
      <label htmlFor="new-invite" className="block text-[14px] text-ink">
        Send this code to one person. It is shown only now and works once.
      </label>
      <input
        id="new-invite"
        readOnly
        value={created.code}
        onFocus={(event) => event.target.select()}
        className="mt-3 h-10 w-full rounded-md border border-rule-strong bg-paper px-3 font-mono text-[14px] text-ink"
      />
      <p className="mt-2 text-[13px] text-ink-soft">Works until {dateTime(created.expiresAt)}.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={() => void copy("code")} className="btn btn-secondary">
          {copied === "code" ? "Code copied" : "Copy code"}
        </button>
        <button type="button" onClick={() => void copy("message")} className="btn btn-secondary">
          {copied === "message" ? "Message copied" : "Copy invite message"}
        </button>
        <button type="button" onClick={onDone} className="btn btn-primary">
          Done
        </button>
      </div>
    </div>
  );
}

function InviteRow({ invite, now }: { invite: AdminInvite; now: number }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => adminApi.cancelInvite(invite.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin", "invites"] }),
  });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-[14px]">
          <p className="truncate text-ink">
            {invite.status === "used"
              ? `Used by ${invite.usedBy ?? "a deleted account"}`
              : invite.status === "expired"
                ? "Expired, never used"
                : "Not used yet"}
          </p>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            created {timeAgo(invite.createdAt, now)}
            {invite.status === "unused" ? ` · works until ${dateTime(invite.expiresAt)}` : ""}
            {invite.aiAllowed ? " · live AI allowed" : ""}
          </p>
        </div>
        {invite.status === "unused" ? (
          <button
            type="button"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate()}
            className={`btn btn-danger ${SMALL}`}
          >
            Cancel invite
          </button>
        ) : null}
      </div>
      {cancel.isError ? <Problem error={cancel.error} /> : null}
    </li>
  );
}

function Invites() {
  const queryClient = useQueryClient();
  const now = useNow(30_000);
  const [days, setDays] = useState<number>(7);
  const [aiAllowed, setAiAllowed] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const query = useQuery({ queryKey: ["admin", "invites"], queryFn: adminApi.invites });
  const create = useMutation({
    mutationFn: () => adminApi.createInvite(days, aiAllowed),
    onSuccess: (data) => {
      setCreated(data);
      setAiAllowed(false);
      return queryClient.invalidateQueries({ queryKey: ["admin", "invites"] });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <Panel title="Invites" lead="One code makes one tester account, which then lasts 7 days.">
      {created ? (
        <InviteReveal created={created} onDone={() => setCreated(null)} />
      ) : (
        <form onSubmit={onSubmit}>
          <label htmlFor="invite-days" className="block text-[13px] text-ink-soft">
            Code can be used for
          </label>
          <div className="mt-1 flex flex-wrap gap-3">
            <select
              id="invite-days"
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              className="h-10 min-w-32 rounded-md border border-rule-strong bg-paper px-3 text-[14px] text-ink"
            >
              {INVITE_DAYS.map((value) => (
                <option key={value} value={value}>
                  {value} {value === 1 ? "day" : "days"}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={create.isPending}
              className="btn btn-primary disabled:opacity-60"
            >
              {create.isPending ? "Creating…" : "Create invite"}
            </button>
          </div>
          <label className="mt-3 flex items-start gap-2 text-[13px] text-ink-soft">
            <input
              type="checkbox"
              checked={aiAllowed}
              onChange={(event) => setAiAllowed(event.target.checked)}
              className="mt-0.5 size-4"
            />
            <span>
              Allow live AI. Only for someone you know is not in the EEA, the UK or Switzerland;
              they still confirm the terms themselves.
            </span>
          </label>
          {create.isError ? <Problem error={create.error} /> : null}
        </form>
      )}
      <div className="mt-5 border-t border-rule pt-2">
        <Loaded query={query}>
          {({ invites }) =>
            invites.length === 0 ? (
              <p className="pt-2 text-[14px] text-ink-soft">No invites yet.</p>
            ) : (
              <ul aria-label="Invites" className="divide-y divide-rule">
                {invites.map((invite) => (
                  <InviteRow key={invite.id} invite={invite} now={now} />
                ))}
              </ul>
            )
          }
        </Loaded>
      </div>
    </Panel>
  );
}

function TesterRow({ tester, now }: { tester: AdminTester; now: number }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => adminApi.deleteTester(tester.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });
  const ai = useMutation({
    mutationFn: () => adminApi.setTesterAi(tester.id, !tester.aiAllowed),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin", "testers"] }),
  });
  const expired = tester.expiresAt !== null && Date.parse(tester.expiresAt) <= now;
  return (
    <li className="py-3 text-[14px]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-ink">{tester.email}</p>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            {tester.eventsToday} {tester.eventsToday === 1 ? "event" : "events"} today ·{" "}
            {tester.projects === 0 ? "no project yet" : "has a project"} ·{" "}
            {tester.expiresAt
              ? expired
                ? "expired, data deleted within the hour"
                : `data deleted ${dateTime(tester.expiresAt)}`
              : "never expires"}{" "}
            · {testerAiText(tester)}
          </p>
        </div>
        {confirming ? null : (
          <button
            type="button"
            disabled={ai.isPending}
            onClick={() => ai.mutate()}
            aria-label={`${tester.aiAllowed ? "Remove" : "Allow"} live AI for ${tester.email}`}
            className={`btn btn-secondary ${SMALL}`}
          >
            {tester.aiAllowed ? "Remove live AI" : "Allow live AI"}
          </button>
        )}
        {confirming ? null : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={`btn btn-danger ${SMALL}`}
          >
            Delete now
          </button>
        )}
      </div>
      {confirming ? (
        <div
          role="group"
          aria-label={`Delete ${tester.email}`}
          className="mt-2 flex flex-wrap items-center gap-3"
        >
          <p className="text-[13px] text-ink-soft">
            Delete this account, its project, keys and errors? This cannot be undone.
          </p>
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
            className={`btn btn-danger ${SMALL}`}
          >
            {remove.isPending ? "Deleting…" : "Yes, delete"}
          </button>
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => setConfirming(false)}
            className={`btn ${SMALL}`}
          >
            Keep
          </button>
        </div>
      ) : null}
      {remove.isError ? <Problem error={remove.error} /> : null}
      {ai.isError ? <Problem error={ai.error} /> : null}
    </li>
  );
}

function Testers() {
  const now = useNow(30_000);
  const query = useQuery({ queryKey: ["admin", "testers"], queryFn: adminApi.testers });
  return (
    <Panel
      title="Testers"
      lead="People who signed up with an invite. At most 10 at a time; each account and its data are deleted after 7 days."
    >
      <Loaded query={query}>
        {({ testers }) =>
          testers.length === 0 ? (
            <p className="text-[14px] text-ink-soft">No testers yet.</p>
          ) : (
            <ul aria-label="Testers" className="divide-y divide-rule">
              {testers.map((tester) => (
                <TesterRow key={tester.id} tester={tester} now={now} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </Panel>
  );
}

export function AdminPage() {
  const user = useSession().data?.user;
  if (user?.role !== "owner") {
    return (
      <section className="page py-10 sm:py-14">
        <h1 className="text-[28px] text-ink">Admin</h1>
        <p className="mt-3 text-[15px] text-ink-soft">Only the site owner can open this page.</p>
      </section>
    );
  }
  return (
    <section className="page py-10 sm:py-14">
      <header className="mb-8">
        <h1 className="text-[clamp(28px,3vw,36px)] text-ink">Admin</h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          Invite testers, watch today&apos;s load, and switch things off if something goes wrong.
        </p>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="grid min-w-0 gap-6">
          <Switches />
          <Invites />
        </div>
        <div className="grid min-w-0 gap-6">
          <Usage />
          <Queue />
          <Testers />
        </div>
      </div>
    </section>
  );
}
