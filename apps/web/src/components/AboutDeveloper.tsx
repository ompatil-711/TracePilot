import { ScrollIn } from "./ScrollIn";
import { WindowBar } from "./WindowBar";

const LINKS = [
  { label: "Portfolio", handle: "ompatil.site", href: "https://www.ompatil.site" },
  { label: "GitHub", handle: "@ompatil-711", href: "https://github.com/ompatil-711" },
  {
    label: "LinkedIn",
    handle: "in/om-patil",
    href: "https://www.linkedin.com/in/om-patil-57820a248/",
  },
];

function ArrowUpRight() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0 text-ink-soft transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  );
}

export function AboutDeveloper() {
  return (
    <section aria-labelledby="about-dev" className="overflow-x-clip">
      <div className="page pb-24 lg:pb-32">
        <ScrollIn>
          <div className="card grid gap-12 p-7 sm:p-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center lg:gap-16 lg:p-14">
            <div>
              <p className="font-mono text-[12px] tracking-[0.14em] text-ok uppercase">
                About the developer
              </p>
              <div className="mt-6 flex items-center gap-5">
                <span
                  aria-hidden="true"
                  className="grid size-14 shrink-0 place-items-center rounded-full border border-rule-strong bg-sheet-strong font-mono text-[18px] text-ink"
                >
                  OP
                </span>
                <div>
                  <h2 id="about-dev" className="text-[clamp(30px,3.4vw,44px)] leading-[1.05]">
                    Om Patil
                  </h2>
                  <p className="mt-1 text-[15px] text-ink-soft">
                    Full-stack developer · B.Tech CSE, VIT
                  </p>
                </div>
              </div>
              <p className="mt-8 max-w-xl text-[17px] leading-[1.7] text-ink-soft">
                TracePilot began with one question:{" "}
                <span className="text-ink">
                  what really happens to an error after it is thrown?
                </span>{" "}
                Finding out, one piece at a time, turned into this project. I enjoy building
                software that stays calm and dependable under pressure, and I am always glad to
                learn from people who do it well.
              </p>
            </div>

            <nav aria-label="Om Patil elsewhere" className="panel overflow-hidden">
              <WindowBar title="~/om/links" />
              <ul className="divide-y divide-rule">
                {LINKS.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex min-h-16 items-center justify-between gap-4 px-5 transition-colors duration-150 hover:bg-sheet-strong"
                    >
                      <span>
                        <span className="block text-[15px] font-medium text-ink">{link.label}</span>
                        <span className="block font-mono text-[12px] text-ink-soft">
                          {link.handle}
                        </span>
                      </span>
                      <ArrowUpRight />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </ScrollIn>
      </div>
    </section>
  );
}
