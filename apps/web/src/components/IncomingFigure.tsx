import type { ReactNode } from "react";

const TYPE_ERROR = "Cannot read properties of undefined (reading 'percent')";

interface Line {
  time: string;
  type: string;
  message: ReactNode;
  route: string;
  grouped: boolean;
}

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
    message: (
      <>
        Login failed for <span className="redacted redact-in">visitor@sample-shop.test</span> with
        password=<span className="redacted redact-in">hunter2-demo</span>
      </>
    ),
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

export function IncomingFigure() {
  return (
    <figure
      aria-label="Six incoming errors from a shop. Four are the same TypeError and become one issue; the email and password in a login error are blacked out."
      className="incoming border border-rule bg-sheet"
    >
      <div className="flex items-baseline justify-between border-b border-rule px-4 py-3 text-[14px] text-ink-soft">
        <span>Incoming errors, sample shop</span>
        <span className="font-mono text-[13px]">6 events</span>
      </div>
      <ol className="font-mono text-[13px] leading-[1.55]" aria-hidden="true">
        {LINES.map((line, index) => (
          <li
            key={index}
            className={`incoming-line grid grid-cols-[auto_1fr] gap-x-3 border-b border-rule/60 px-4 py-2 ${
              line.grouped ? "is-grouped" : ""
            }`}
            style={{ animationDelay: `${150 + index * 170}ms` }}
          >
            <span className="hidden text-ink-soft sm:inline">{line.time}</span>
            <span className="col-start-1 sm:col-start-2">
              <span className={line.grouped ? "text-signal" : ""}>{line.type}</span>{" "}
              <span className="text-ink-soft">{line.route}</span>
              <br />
              <span className="break-words">{line.message}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="incoming-issue px-4 py-4">
        <p className="text-[13px] text-ink-soft">Stored as one issue</p>
        <p className="mt-1 font-medium leading-snug">TypeError: {TYPE_ERROR}</p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-[14px] text-ink-soft">
          <span>in applyCoupon</span>
          <span className="tabular-nums">4 events</span>
          <span>open</span>
        </p>
      </div>
    </figure>
  );
}
