import { Link } from "react-router";
import { IncomingFigure } from "../components/IncomingFigure";
import { ServerStatus } from "../wake/ServerStatus";

const SOURCE = "https://github.com/ompatil-711/TracePilot";

const NORMALISED = [
  {
    raw: "Payment gateway did not answer in 8423ms for cart cart_512983",
    clean: "Payment gateway did not answer in <num>ms for cart cart_<num>",
  },
  {
    raw: "Payment gateway did not answer in 9107ms for cart cart_770214",
    clean: "Payment gateway did not answer in <num>ms for cart cart_<num>",
  },
  {
    raw: "Payment gateway did not answer in 8650ms for cart cart_305566",
    clean: "Payment gateway did not answer in <num>ms for cart cart_<num>",
  },
];

const SDK_SNIPPET = `import express from "express";
import TracePilot from "tracepilot-node";

TracePilot.init({
  apiKey: process.env.TRACEPILOT_KEY,
  endpoint: "https://tracepilot-tan.vercel.app",
  service: "shop-api",
});

const app = express();
// ...your routes
app.use(TracePilot.errorHandler());`;

function SectionHead({ id, title, lead }: { id: string; title: string; lead: string }) {
  return (
    <div className="max-w-2xl">
      <h2 id={id} className="text-[clamp(28px,3.2vw,40px)] leading-[1.1]">
        {title}
      </h2>
      <p className="mt-4 text-ink-soft">{lead}</p>
    </div>
  );
}

export function HomePage() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:pt-20">
        <div>
          <h1 className="text-[clamp(40px,5.4vw,68px)] leading-[1.02]">
            Error tracking for Node.js apps
          </h1>
          <p className="mt-6 max-w-[34rem] text-[19px] leading-[1.55] text-ink-soft">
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
          <p className="mt-6 max-w-[34rem] text-[15px] text-ink-soft">
            The demo sends 50 copies of one crash from a sample shop. You will see one issue with a
            count of 50.
          </p>
          <div className="mt-4 md:hidden">
            <ServerStatus />
          </div>
        </div>
        <IncomingFigure />
      </section>

      <section aria-labelledby="grouping" className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <SectionHead
            id="grouping"
            title="One issue per bug, not per crash"
            lead="Before grouping, TracePilot rewrites the parts of a message that change between copies: ids, numbers, emails and times. Messages that differ only there get the same fingerprint, together with the error type and the top three frames of your own code."
          />
          <div className="mt-10 overflow-x-auto border border-rule bg-sheet">
            <table className="w-full border-collapse text-left font-mono text-[13px]">
              <caption className="sr-only">
                Three raw messages and the one message they become
              </caption>
              <thead className="font-sans text-[14px] text-ink-soft max-sm:sr-only">
                <tr className="border-b border-rule">
                  <th scope="col" className="px-4 py-3 font-normal">
                    Message as sent
                  </th>
                  <th scope="col" className="px-4 py-3 font-normal">
                    Message used for grouping
                  </th>
                </tr>
              </thead>
              <tbody>
                {NORMALISED.map((row) => (
                  <tr
                    key={row.raw}
                    className="border-b border-rule/60 last:border-b-0 max-sm:block max-sm:py-2"
                  >
                    <td className="px-4 py-3 align-top max-sm:block max-sm:py-1">{row.raw}</td>
                    <td className="px-4 py-3 align-top text-ink-soft max-sm:block max-sm:py-1">
                      <span className="font-sans sm:hidden">Grouped as </span>
                      {row.clean}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-labelledby="redaction" className="border-t border-rule">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <SectionHead
            id="redaction"
            title="Secrets removed before storage"
            lead="The SDK cleans each event on your server, and the API cleans it again before queueing. It catches JWTs, Bearer tokens, API keys from Stripe, GitHub, AWS and Google, emails, phone numbers, and card numbers that pass the Luhn check."
          />
          <div className="border border-rule bg-sheet font-mono text-[13px] leading-[1.7]">
            <p className="border-b border-rule px-4 py-3 font-sans text-[14px] text-ink-soft">
              The login error, as stored
            </p>
            <pre className="overflow-x-auto px-4 py-4 whitespace-pre-wrap">
              <span className="text-ink-soft">message:</span> Login failed for{" "}
              <span className="redacted">visitor@sample-shop.test</span> with password=
              <span className="redacted">hunter2-demo</span>
              {"\n"}
              <span className="text-ink-soft">extra.body.email:</span>{" "}
              <span className="redacted">visitor@sample-shop.test</span>
              {"\n"}
              <span className="text-ink-soft">extra.body.password:</span>{" "}
              <span className="redacted">hunter2-demo</span>
              {"\n"}
              <span className="text-ink-soft">tags.user:</span> a14a714c81943f9c
            </pre>
          </div>
        </div>
      </section>

      <section aria-labelledby="sdk" className="border-t border-rule">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <SectionHead
            id="sdk"
            title="Send errors from Express in six lines"
            lead="The Node SDK never throws into your app. It batches events, retries for two minutes while the server wakes, and drops the oldest events when its buffer of 100 is full."
          />
          <pre className="overflow-x-auto border border-rule bg-sheet px-4 py-4 font-mono text-[13px] leading-[1.7]">
            <code>{SDK_SNIPPET}</code>
          </pre>
        </div>
      </section>

      <section aria-labelledby="limits" className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <h2 id="limits" className="text-[clamp(28px,3.2vw,40px)] leading-[1.1]">
            What to expect from the demo
          </h2>
          <dl className="mt-10 grid gap-x-16 border-t border-rule md:grid-cols-3">
            <div className="border-b border-rule py-5">
              <dt className="font-medium">A slow first load</dt>
              <dd className="mt-1 text-ink-soft">
                The API runs on free hosting and sleeps after 15 idle minutes. Waking it takes about
                a minute; the status at the top shows where it is.
              </dd>
            </div>
            <div className="border-b border-rule py-5">
              <dt className="font-medium">Fresh data every night</dt>
              <dd className="mt-1 text-ink-soft">
                The sample shop&apos;s issues are reset at 03:00 UTC, so what you trigger today is
                gone tomorrow.
              </dd>
            </div>
            <div className="border-b border-rule py-5">
              <dt className="font-medium">Ten buttons per ten minutes</dt>
              <dd className="mt-1 text-ink-soft">
                Each visitor can trigger ten scenarios every ten minutes, and the demo stops at
                1,000 events a day.
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </>
  );
}
