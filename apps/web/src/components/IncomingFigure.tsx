import type { ReactNode } from "react";
import { WindowBar } from "./WindowBar";

const TYPE_ERROR = "Cannot read properties of undefined (reading 'percent')";

interface Line {
  time: string;
  type: string;
  message: ReactNode;
  route: string;
  grouped: boolean;
}

const LOGIN_MESSAGE = (
  <>
    Login failed for <span className="redacted redact-in">visitor@sample-shop.test</span> with
    password=<span className="redacted redact-in">hunter2-demo</span>
  </>
);

const LINES: Line[] = [
  {
    time: "14:02:07",
    type: "TypeError",
    message: TYPE_ERROR,
    route: "POST /checkout",
    grouped: true,
  },
  {
    time: "14:02:07",
    type: "PaymentTimeoutError",
    message: "Payment gateway did not answer in 8423ms for cart cart_512983",
    route: "POST /checkout/pay",
    grouped: false,
  },
  {
    time: "14:02:08",
    type: "TypeError",
    message: TYPE_ERROR,
    route: "POST /checkout",
    grouped: true,
  },
  {
    time: "14:02:09",
    type: "LoginError",
    message: LOGIN_MESSAGE,
    route: "POST /login",
    grouped: false,
  },
  {
    time: "14:02:09",
    type: "TypeError",
    message: TYPE_ERROR,
    route: "POST /checkout",
    grouped: true,
  },
  {
    time: "14:02:10",
    type: "TypeError",
    message: TYPE_ERROR,
    route: "POST /checkout",
    grouped: true,
  },
];

function IssueRow({
  title,
  where,
  count,
  tone,
}: {
  title: ReactNode;
  where: string;
  count: number;
  tone: "signal" | "warn" | "muted";
}) {
  const dot = tone === "signal" ? "bg-signal" : tone === "warn" ? "bg-warn" : "bg-ink-soft";
  return (
    <div className="flex items-start gap-3 rounded-md border border-rule bg-sheet px-3 py-2.5">
      <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium break-words">{title}</p>
        <p className="text-[12px] text-ink-soft">{where}</p>
      </div>
      <span className="rounded-full bg-sheet-strong px-2 py-0.5 font-mono text-[12px] tabular-nums">
        {count}
      </span>
    </div>
  );
}

export function IncomingFigure() {
  return (
    <figure
      aria-label="Six incoming errors from a shop. Four are the same TypeError and become one issue; the email and password in a login error are blacked out."
      className="panel overflow-hidden text-left"
    >
      <WindowBar
        title="TracePilot — shop-api"
        right={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/25 px-2 py-0.5 text-[12px] text-ok">
            <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-ok" />
            Live
          </span>
        }
      />

      <div aria-hidden="true">
        <div>
          <p className="flex justify-between border-b border-rule px-4 py-2 text-[12px] text-ink-soft">
            <span>Incoming events</span>
            <span className="font-mono">6</span>
          </p>
          <ol>
            {LINES.map((line, index) => (
              <li
                key={index}
                className="incoming-line grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-rule px-4 py-1.5"
                style={{ animationDelay: `${150 + index * 170}ms` }}
              >
                <span className="pt-px font-mono text-[11.5px] text-ink-soft/70">{line.time}</span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[13px]">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 shrink-0 rounded-full ${line.grouped ? "bg-signal" : "bg-warn"}`}
                    />
                    <span className="font-medium">{line.type}</span>
                    <span className="truncate font-mono text-[11.5px] text-ink-soft">
                      {line.route}
                    </span>
                  </span>
                  <span className="block truncate pl-3.5 font-mono text-[11.5px] text-ink-soft">
                    {line.message}
                  </span>
                </span>
                {line.grouped ? (
                  <span
                    className="group-tag mt-px rounded-sm border border-rule-strong px-1.5 font-mono text-[11px] text-ink-soft"
                    style={{ animationDelay: `${1550 + index * 60}ms` }}
                  >
                    ISS-1
                  </span>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="p-4">
          <p className="pb-2 text-[13px] text-ink-soft">Issues</p>
          <div className="incoming-issue rounded-md border border-rule-strong bg-sheet-strong p-3">
            <p className="flex items-center gap-2 text-[12px] text-ink-soft">
              <span className="rounded-sm border border-rule-strong px-1.5 font-mono text-[11px]">
                ISS-1
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-signal" />4 events
                grouped
              </span>
            </p>
            <p className="mt-2 text-[14px] leading-snug font-medium">TypeError: {TYPE_ERROR}</p>
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-soft">
              <span className="font-mono">applyCoupon</span>
              <span>src/checkout.ts:42</span>
              <span className="text-ok">open</span>
            </p>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <IssueRow
              title="PaymentTimeoutError"
              where="POST /checkout/pay"
              count={1}
              tone="warn"
            />
            <IssueRow
              title={
                <>
                  LoginError: <span className="redacted">visitor@sample</span>
                </>
              }
              where="POST /login, secrets hidden"
              count={1}
              tone="muted"
            />
          </div>
        </div>
      </div>
    </figure>
  );
}
