import type { ReactNode } from "react";
import { Link } from "react-router";
import { IncomingFigure } from "../components/IncomingFigure";
import { ScrollIn } from "../components/ScrollIn";
import { WindowBar } from "../components/WindowBar";
import { useReveal } from "../lib/use-reveal";
import { ServerStatus } from "../wake/ServerStatus";

const SOURCE = "https://github.com/ompatil-711/TracePilot";

const HERO_FACTS = [
  { value: "50 to 1", label: "crashes grouped into one issue" },
  { value: "2 passes", label: "of secret removal per event" },
  { value: "0", label: "errors thrown into your app" },
];

const PIPELINE = [
  { name: "Your app", detail: "SDK redacts and batches" },
  { name: "API", detail: "checks the key, redacts again" },
  { name: "Queue", detail: "Redis keeps the event safe" },
  { name: "Worker", detail: "fingerprints and groups" },
  { name: "Issues", detail: "one row in Postgres" },
];

const RAW_MESSAGES = [
  "Payment gateway did not answer in 8423ms for cart_512983",
  "Payment gateway did not answer in 9107ms for cart_770214",
  "Payment gateway did not answer in 8650ms for cart_305566",
];

const LIMITS = [
  [
    "Slow first load",
    "The free API sleeps after 15 idle minutes and takes about a minute to wake.",
  ],
  ["Nightly reset", "The sample shop's issues are cleared at 03:00 UTC."],
  ["Fair use", "Ten scenarios per visitor every ten minutes, 1,000 events a day."],
];

function Tile({
  className = "",
  from,
  title,
  body,
  children,
}: {
  className?: string;
  from?: "left" | "right" | "bottom";
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <ScrollIn className={className} from={from}>
      <article className="card lift flex h-full flex-col overflow-hidden p-6">
        <h3 className="text-[19px] leading-tight">{title}</h3>
        <p className="mt-1.5 max-w-md text-[15px] text-ink-soft">{body}</p>
        <div className="mt-5 flex flex-1 flex-col justify-end">{children}</div>
      </article>
    </ScrollIn>
  );
}

function Pipeline() {
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="absolute top-5 right-[10%] left-[10%] hidden h-px bg-rule md:block"
      >
        <span className="pulse-x absolute -top-[3px] size-[7px] -translate-x-1/2 rounded-full bg-ok" />
      </div>
      <div aria-hidden="true" className="absolute top-5 bottom-5 left-5 w-px bg-rule md:hidden">
        <span className="pulse-y absolute -left-[3px] size-[7px] -translate-y-1/2 rounded-full bg-ok" />
      </div>
      <ol className="relative grid gap-5 md:grid-cols-5">
        {PIPELINE.map((stage, index) => (
          <li key={stage.name} className="flex items-center gap-4 md:flex-col md:text-center">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-rule bg-paper font-mono text-[13px] text-ok shadow-[0_0_0_6px_rgb(11_11_13)]">
              {index + 1}
            </span>
            <span>
              <span className="block text-[16px] font-semibold">{stage.name}</span>
              <span className="block text-[14px] text-ink-soft">{stage.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function SdkSnippet() {
  return (
    <pre className="overflow-x-auto p-5 text-[13px] leading-[1.75]">
      <code>
        <span className="tok-k">import</span> TracePilot <span className="tok-k">from</span>{" "}
        <span className="tok-s">&quot;tracepilot-node&quot;</span>;{"\n\n"}
        TracePilot.<span className="tok-f">init</span>({"{\n"}
        {"  "}apiKey: process.env.TRACEPILOT_KEY,{"\n"}
        {"  "}endpoint: <span className="tok-s">&quot;https://tracepilot-tan.vercel.app&quot;</span>
        ,{"\n"}
        {"  "}service: <span className="tok-s">&quot;shop-api&quot;</span>,{"\n"}
        {"});\n\n"}
        <span className="tok-c">{"// after your routes"}</span>
        {"\n"}
        app.<span className="tok-f">use</span>(TracePilot.
        <span className="tok-f">errorHandler</span>
        ());
      </code>
    </pre>
  );
}

function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="overflow-x-clip border-t border-rule">
      <div className="page flex flex-col justify-center py-20 lg:min-h-[calc(100svh-4rem)] lg:py-8">
        <div data-reveal className="grid gap-4 lg:grid-cols-2 lg:items-end">
          <h2 id={id} className="text-[clamp(30px,3.4vw,46px)] leading-[1.05]">
            {title}
          </h2>
          <p className="max-w-lg text-[17px] text-ink-soft lg:justify-self-end">{lead}</p>
        </div>
        <div className="mt-8 grid gap-4 lg:grid-cols-6">{children}</div>
      </div>
    </section>
  );
}

export function HomePage() {
  useReveal();
  return (
    <>
      <section className="page grid items-center gap-12 py-14 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-10">
        <div>
          <div className="pill">
            <ServerStatus />
          </div>
          <h1 className="hero-title mt-6 text-[clamp(40px,4vw,64px)] leading-[1.02]">
            Error tracking for Node.js apps
          </h1>
          <p className="mt-6 max-w-lg text-[17px] leading-[1.6] text-ink-soft">
            TracePilot groups repeated crashes into one issue and strips passwords, tokens and card
            numbers from every event before it reaches the database.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/demo" className="btn btn-primary">
              Try the demo
            </Link>
            <a href={SOURCE} className="btn btn-secondary">
              Read the source
            </a>
          </div>
          <dl className="mt-10 grid grid-cols-3 divide-x divide-rule border-t border-rule pt-6">
            {HERO_FACTS.map((fact) => (
              <div key={fact.value} className="px-4 first:pl-0">
                <dt className="sr-only">{fact.label}</dt>
                <dd className="text-[clamp(18px,1.8vw,24px)] font-[520] tracking-tight">
                  {fact.value}
                </dd>
                <dd aria-hidden="true" className="mt-1 text-[13px] leading-snug text-ink-soft">
                  {fact.label}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <IncomingFigure />
      </section>

      <Section
        id="inside"
        title="What happens to every error"
        lead="From the moment your app throws to the moment you read it. Each step is safe to run twice."
      >
        <Tile
          className="lg:col-span-6"
          title="The path of one event"
          body="Five stops. Secrets are gone before the event waits in a queue."
        >
          <div>
            <Pipeline />
          </div>
        </Tile>

        <Tile
          className="lg:col-span-4"
          from="left"
          title="One issue per bug, not per crash"
          body="Ids, numbers, emails and times are rewritten before grouping. Messages that differ only there share one fingerprint."
        >
          <div className="rounded-md border border-rule bg-paper p-4 font-mono text-[12px] leading-[1.7]">
            {RAW_MESSAGES.map((message, index) => (
              <p
                key={message}
                className="truncate text-ink-soft"
                style={{ opacity: 1 - index * 0.15 }}
              >
                {message}
              </p>
            ))}
            <div className="my-3 h-px bg-rule" />
            <div className="flex items-center justify-between gap-3">
              <p className="truncate text-ok">
                Payment gateway did not answer in &lt;num&gt;ms for cart_&lt;num&gt;
              </p>
              <span className="shrink-0 rounded-full bg-ok-wash px-2.5 py-0.5 text-ok">x 50</span>
            </div>
          </div>
        </Tile>

        <Tile
          className="lg:col-span-2"
          from="right"
          title="Secrets removed twice"
          body="Once by the SDK on your server, once by the API before queueing."
        >
          <div className="rounded-md border border-rule bg-paper p-4 font-mono text-[12px] leading-[1.9]">
            <p>
              <span className="text-ink-soft">authorization:</span>{" "}
              <span className="redacted">Bearer eyJhbGciOi</span>
            </p>
            <p>
              <span className="text-ink-soft">card:</span>{" "}
              <span className="redacted">4242 4242 4242 4242</span>
            </p>
            <p>
              <span className="text-ink-soft">user:</span> a14a714c81943f9c{" "}
              <span className="text-ok">hashed</span>
            </p>
          </div>
        </Tile>
      </Section>

      <Section
        id="setup"
        title="Add it to your app in six lines"
        lead="Install the SDK, give it your project key, and put the error handler after your routes."
      >
        <Tile
          className="lg:col-span-2"
          from="left"
          title="Never breaks your app"
          body="The SDK swallows its own failures and keeps going."
        >
          <div className="grid grid-cols-3 gap-2">
            {[
              ["100", "events buffered"],
              ["2 min", "retry window"],
              ["0", "throws"],
            ].map(([value, label]) => (
              <div key={label} className="rounded-md border border-rule bg-sheet px-3 py-3">
                <p className="text-[20px] font-semibold tracking-tight">{value}</p>
                <p className="text-[12.5px] text-ink-soft">{label}</p>
              </div>
            ))}
          </div>
        </Tile>

        <ScrollIn className="lg:col-span-4" from="right">
          <div className="panel h-full overflow-hidden">
            <WindowBar title="src/server.ts" />
            <SdkSnippet />
          </div>
        </ScrollIn>

        <ScrollIn className="lg:col-span-6">
          <article className="card lift h-full p-6">
            <h3 className="text-[19px] leading-tight">Before you try the demo</h3>
            <dl className="mt-2 grid gap-x-8 divide-y divide-rule md:grid-cols-3 md:divide-y-0">
              {LIMITS.map(([title, body]) => (
                <div
                  key={title}
                  className="py-3 md:border-l md:border-rule md:pl-5 md:first:border-l-0 md:first:pl-0"
                >
                  <dt className="text-[15px] font-semibold">{title}</dt>
                  <dd className="text-[14px] text-ink-soft">{body}</dd>
                </div>
              ))}
            </dl>
          </article>
        </ScrollIn>
      </Section>

      <section aria-labelledby="cta" className="overflow-x-clip border-t border-rule">
        <div className="page py-20 lg:py-28">
          <ScrollIn>
            <div className="panel flex flex-col gap-6 px-6 py-10 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:py-12">
              <div>
                <h2 id="cta" className="text-[clamp(26px,3vw,38px)] leading-[1.1]">
                  Watch 50 crashes become one issue
                </h2>
                <p className="mt-2 text-ink-soft">
                  No sign-up. Break the sample shop and see the issue it creates.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to="/demo" className="btn btn-primary">
                  Try the demo
                </Link>
                <a href={SOURCE} className="btn btn-secondary">
                  Read the source
                </a>
              </div>
            </div>
          </ScrollIn>
        </div>
      </section>
    </>
  );
}
