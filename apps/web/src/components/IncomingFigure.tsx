import type { ReactNode } from "react";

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
        <p className="truncate text-[14px] font-medium">{title}</p>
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
      className="glass-strong overflow-hidden text-left"
    >
      <div className="flex items-center gap-3 border-b border-rule px-4 py-3">
        <span aria-hidden="true" className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-signal/80" />
          <span className="size-2.5 rounded-full bg-warn/80" />
          <span className="size-2.5 rounded-full bg-ok/80" />
        </span>
        <span className="text-[13px] text-ink-soft">sample-shop / shop-api</span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-ok-wash px-2.5 py-0.5 text-[12px] text-ok">
          <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-ok" />
          Live
        </span>
      </div>

      <div aria-hidden="true" className="grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="border-rule lg:border-r">
          <p className="flex justify-between px-4 pt-4 pb-2 text-[13px] text-ink-soft">
            <span>Incoming events</span>
            <span className="font-mono">6</span>
          </p>
          <ol className="px-2 pb-3 font-mono text-[12.5px] leading-[1.55]">
            {LINES.map((line, index) => (
              <li
                key={index}
                className={`incoming-line grid grid-cols-[auto_1fr] gap-x-3 rounded-md px-2 py-1.5 ${
                  line.grouped ? "is-grouped" : ""
                }`}
                style={{ animationDelay: `${150 + index * 170}ms` }}
              >
                <span className="hidden text-ink-soft/70 sm:inline">{line.time}</span>
                <span className="col-start-1 min-w-0 sm:col-start-2">
                  <span className={line.grouped ? "text-signal" : "text-warn"}>{line.type}</span>{" "}
                  <span className="text-ink-soft">{line.route}</span>
                  <br />
                  <span className="break-words text-ink/90">{line.message}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="border-t border-rule p-4 lg:border-t-0">
          <p className="pb-3 text-[13px] text-ink-soft">Issues</p>
          <div className="incoming-issue rounded-md border border-signal/40 bg-signal-wash p-3">
            <p className="text-[12px] text-signal">4 events grouped into one issue</p>
            <p className="mt-1 text-[14px] leading-snug font-medium">TypeError: {TYPE_ERROR}</p>
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-soft">
              <span className="font-mono">applyCoupon</span>
              <span>src/checkout.ts:42</span>
              <span className="text-ok">open</span>
            </p>
          </div>
          <div className="mt-2 space-y-2">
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
