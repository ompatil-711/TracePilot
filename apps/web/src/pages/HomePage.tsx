import type { ReactNode } from "react";
import { Link } from "react-router";
import { IncomingFigure } from "../components/IncomingFigure";
import { ServerStatus } from "../wake/ServerStatus";

const SOURCE = "https://github.com/ompatil-711/TracePilot";

const STEPS = [
  {
    title: "Your app throws",
    body: "The Node SDK catches the error, removes secrets on your server and sends it in a batch.",
  },
  {
    title: "The API checks it",
    body: "It verifies the project key, applies rate limits, redacts again and puts the event on a queue.",
  },
  {
    title: "A worker groups it",
    body: "Ids, numbers and times are rewritten, then a fingerprint decides which issue the event joins.",
  },
  {
    title: "You see one issue",
    body: "One row with a count, the latest stack trace and the recent events, instead of fifty alerts.",
  },
];

const LIMITS = [
  {
    title: "A slow first load",
    body: "The API runs on free hosting and sleeps after 15 idle minutes. Waking takes about a minute, and the status pill shows where it is.",
  },
  {
    title: "Fresh data every night",
    body: "The sample shop's issues reset at 03:00 UTC, so what you trigger today is gone tomorrow.",
  },
  {
    title: "Ten triggers per ten minutes",
    body: "Each visitor can run ten scenarios every ten minutes, and the demo stops at 1,000 events a day.",
  },
];

const SDK_POINTS = [
  "Unhandled errors and rejections are caught too",
  "User ids are hashed before they leave your server",
  "Keys are stored as hashes and can be revoked",
];

function SectionHead({ id, title, lead }: { id: string; title: string; lead: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <h2 id={id} className="text-[clamp(28px,3.4vw,42px)] leading-[1.1]">
        {title}
      </h2>
      <p className="mt-4 text-[17px] text-ink-soft">{lead}</p>
    </div>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 place-items-center rounded-md border border-rule bg-sheet-strong text-ok"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    </span>
  );
}

function FeatureCard({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <article className="glass flex flex-col p-6">
      <Icon>{icon}</Icon>
      <h3 className="mt-5 text-[19px]">{title}</h3>
      <p className="mt-2 text-[15px] text-ink-soft">{body}</p>
      <div className="mt-6 flex-1 rounded-md border border-rule bg-paper/50 p-3 font-mono text-[12px] leading-[1.7]">
        {children}
      </div>
    </article>
  );
}

function SdkSnippet() {
  return (
    <pre className="overflow-x-auto p-5 text-[13px] leading-[1.75]">
      <code>
        <span className="tok-k">import</span> express <span className="tok-k">from</span>{" "}
        <span className="tok-s">&quot;express&quot;</span>;{"\n"}
        <span className="tok-k">import</span> TracePilot <span className="tok-k">from</span>{" "}
        <span className="tok-s">&quot;tracepilot-node&quot;</span>;{"\n\n"}
        TracePilot.<span className="tok-f">init</span>({"{\n"}
        {"  "}apiKey: process.env.TRACEPILOT_KEY,{"\n"}
        {"  "}endpoint: <span className="tok-s">&quot;https://tracepilot-tan.vercel.app&quot;</span>
        ,{"\n"}
        {"  "}service: <span className="tok-s">&quot;shop-api&quot;</span>,{"\n"}
        {"});\n\n"}
        <span className="tok-k">const</span> app = <span className="tok-f">express</span>();{"\n"}
        <span className="tok-c">{"// ...your routes"}</span>
        {"\n"}
        app.<span className="tok-f">use</span>(TracePilot.
        <span className="tok-f">errorHandler</span>
        ());
      </code>
    </pre>
  );
}

export function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="grid-backdrop absolute inset-0" />
        <div className="page relative pt-16 pb-20 text-center sm:pt-24">
          <div className="pill lg:hidden">
            <ServerStatus />
          </div>
          <h1 className="hero-title mx-auto mt-6 max-w-4xl text-[clamp(42px,6.4vw,76px)] leading-[1.02] lg:mt-0">
            Error tracking for Node.js apps
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-[clamp(17px,1.6vw,19px)] leading-[1.6] text-ink-soft">
            TracePilot groups repeated crashes into one issue and strips passwords, tokens and card
            numbers from every event before it reaches the database.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link to="/demo" className="btn btn-primary">
              Try the demo
            </Link>
            <a href={SOURCE} className="btn btn-secondary">
              Read the source
            </a>
          </div>
          <p className="mt-5 text-[14px] text-ink-soft">
            The demo sends 50 copies of one crash. You will see one issue with a count of 50.
          </p>
          <div className="relative mx-auto mt-14 max-w-5xl">
            <div
              aria-hidden="true"
              className="absolute -inset-x-10 -top-10 bottom-0 rounded-[40px] bg-[radial-gradient(closest-side,rgb(61_214_181/0.18),transparent)] blur-2xl"
            />
            <div className="relative">
              <IncomingFigure />
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="features" className="page py-16 sm:py-24">
        <SectionHead
          id="features"
          title="Less noise, no leaked secrets"
          lead="Three things TracePilot does to every error, from the moment your app throws to the moment you read it."
        />
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          <FeatureCard
            icon={
              <>
                <rect x="3" y="4" width="18" height="5" rx="1.5" />
                <rect x="3" y="15" width="18" height="5" rx="1.5" />
                <path d="M12 9v6" />
              </>
            }
            title="One issue per bug"
            body="Messages that differ only in ids, numbers or times get the same fingerprint, with the error type and your top three frames."
          >
            <p className="text-ink-soft">in 8423ms for cart_512983</p>
            <p className="text-ink-soft">in 9107ms for cart_770214</p>
            <p className="mt-1 text-ok">in &lt;num&gt;ms for cart_&lt;num&gt;</p>
          </FeatureCard>
          <FeatureCard
            icon={
              <>
                <rect x="4" y="10" width="16" height="10" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </>
            }
            title="Secrets removed twice"
            body="The SDK cleans each event on your server and the API cleans it again: JWTs, API keys, emails, phones and Luhn-valid cards."
          >
            <p>
              <span className="text-ink-soft">email:</span>{" "}
              <span className="redacted">visitor@sample-shop</span>
            </p>
            <p>
              <span className="text-ink-soft">password:</span>{" "}
              <span className="redacted">hunter2-dem</span>
            </p>
            <p>
              <span className="text-ink-soft">user:</span> a14a714c81943f9c
            </p>
          </FeatureCard>
          <FeatureCard
            icon={
              <>
                <path d="M12 3 4 7v5c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V7l-8-4Z" />
                <path d="m9 12 2 2 4-4" />
              </>
            }
            title="Never breaks your app"
            body="The SDK never throws into your code. It batches events, retries for two minutes and drops the oldest when its buffer is full."
          >
            <p className="flex justify-between">
              <span className="text-ink-soft">buffer</span>
              <span>100 events</span>
            </p>
            <p className="flex justify-between">
              <span className="text-ink-soft">retry window</span>
              <span>2 min</span>
            </p>
            <p className="flex justify-between">
              <span className="text-ink-soft">errors thrown</span>
              <span className="text-ok">0</span>
            </p>
          </FeatureCard>
        </div>
      </section>

      <section aria-labelledby="flow" className="page py-16 sm:py-24">
        <SectionHead
          id="flow"
          title="How an error travels"
          lead="Four steps from a crash in your shop to one readable issue. Each step is safe to run twice."
        />
        <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="glass relative p-6">
              <span className="font-mono text-[13px] text-ok">Step {index + 1}</span>
              <h3 className="mt-3 text-[18px]">{step.title}</h3>
              <p className="mt-2 text-[15px] text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="sdk" className="page py-16 sm:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2 id="sdk" className="text-[clamp(28px,3.4vw,42px)] leading-[1.1]">
              Send errors from Express in six lines
            </h2>
            <p className="mt-4 text-[17px] text-ink-soft">
              Add the SDK, give it your project key, and put the error handler after your routes.
            </p>
            <ul className="mt-8 space-y-3 text-[15px]">
              {SDK_POINTS.map((item) => (
                <li key={item} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 grid size-4 shrink-0 place-items-center rounded-full bg-ok-wash"
                  >
                    <span className="size-1.5 rounded-full bg-ok" />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="glass-strong overflow-hidden">
            <div className="flex items-center gap-3 border-b border-rule px-4 py-3">
              <span aria-hidden="true" className="flex gap-1.5">
                <span className="size-2.5 rounded-full bg-ink-soft/30" />
                <span className="size-2.5 rounded-full bg-ink-soft/30" />
                <span className="size-2.5 rounded-full bg-ink-soft/30" />
              </span>
              <span className="font-mono text-[12px] text-ink-soft">src/server.ts</span>
            </div>
            <SdkSnippet />
          </div>
        </div>
      </section>

      <section aria-labelledby="limits" className="page py-16 sm:py-24">
        <SectionHead
          id="limits"
          title="What to expect from the demo"
          lead="It runs on free hosting, so a few honest limits apply."
        />
        <dl className="mt-14 grid gap-5 md:grid-cols-3">
          {LIMITS.map((limit) => (
            <div key={limit.title} className="glass p-6">
              <dt className="text-[17px] font-semibold">{limit.title}</dt>
              <dd className="mt-2 text-[15px] text-ink-soft">{limit.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="cta" className="page pb-16 sm:pb-24">
        <div className="glass-strong relative overflow-hidden px-6 py-14 text-center sm:px-12">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(40rem_16rem_at_50%_0%,rgb(61_214_181/0.18),transparent),radial-gradient(30rem_14rem_at_90%_100%,rgb(255_107_107/0.14),transparent)]"
          />
          <div className="relative">
            <h2 id="cta" className="text-[clamp(28px,3.4vw,40px)] leading-[1.1]">
              Watch 50 crashes become one issue
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-ink-soft">
              No sign-up. Break the sample shop, then open the issue and read its stack trace.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/demo" className="btn btn-primary">
                Try the demo
              </Link>
              <a href={SOURCE} className="btn btn-secondary">
                Read the source
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
