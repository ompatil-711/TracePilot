import { Link, NavLink, Outlet } from "react-router";
import { ServerStatus } from "../wake/ServerStatus";
import { WakeProvider } from "../wake/WakeProvider";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center px-3 text-[15px] ${
    isActive ? "text-ink underline decoration-2 underline-offset-8" : "text-ink-soft hover:text-ink"
  }`;

export function Layout() {
  return (
    <WakeProvider>
      <div className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-20 focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
        >
          Skip to content
        </a>
        <header className="border-b border-rule">
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2 sm:px-8"
          >
            <Link
              to="/"
              className="mr-auto inline-flex min-h-11 items-center gap-2 text-[19px] font-medium tracking-tight"
            >
              <span aria-hidden="true" className="inline-block h-[0.7em] w-[1.1em] bg-ink" />
              TracePilot
            </Link>
            <div className="hidden md:block">
              <ServerStatus />
            </div>
            <div className="-mx-3 flex items-center">
              <NavLink to="/" end className={navClass}>
                Overview
              </NavLink>
              <NavLink to="/demo" className={navClass}>
                Demo
              </NavLink>
              <a
                href="https://github.com/ompatil-711/TracePilot"
                className={navClass({ isActive: false })}
              >
                Source
              </a>
            </div>
          </nav>
        </header>
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        <footer className="border-t border-rule">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-[14px] text-ink-soft sm:flex-row sm:justify-between sm:px-8">
            <p>TracePilot is a portfolio project. The demo shop and its errors are made up.</p>
            <p>
              <a className="link" href="https://github.com/ompatil-711/TracePilot">
                Source on GitHub
              </a>
            </p>
          </div>
        </footer>
      </div>
    </WakeProvider>
  );
}
