import { Link, NavLink, Outlet } from "react-router";
import { ServerStatus } from "../wake/ServerStatus";
import { WakeProvider } from "../wake/WakeProvider";
import { Logo } from "./Logo";

const SOURCE = "https://github.com/ompatil-711/TracePilot";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-10 items-center rounded-md px-3 text-[14px] transition-colors ${
    isActive ? "bg-sheet-strong text-ink" : "text-ink-soft hover:text-ink"
  }`;

export function Layout() {
  return (
    <WakeProvider>
      <div className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
        >
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-rule bg-paper/60 backdrop-blur-xl">
          <nav aria-label="Main" className="page flex min-h-16 items-center gap-4">
            <Link
              to="/"
              className="mr-auto inline-flex min-h-10 items-center gap-2.5 text-[17px] font-semibold tracking-tight"
            >
              <Logo />
              TracePilot
            </Link>
            <div className="hidden lg:block">
              <ServerStatus />
            </div>
            <div className="flex items-center gap-1">
              <NavLink to="/" end className={navClass}>
                Overview
              </NavLink>
              <NavLink to="/demo" className={navClass}>
                Demo
              </NavLink>
              <a href={SOURCE} className={`${navClass({ isActive: false })} max-sm:hidden`}>
                GitHub
              </a>
            </div>
          </nav>
        </header>
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        <footer className="border-t border-rule bg-paper/40 backdrop-blur-xl">
          <div className="page flex flex-col gap-3 py-8 text-[14px] text-ink-soft sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2.5">
              <Logo />
              TracePilot is a portfolio project. The demo shop and its errors are made up.
            </p>
            <a className="link" href={SOURCE}>
              Source on GitHub
            </a>
          </div>
        </footer>
      </div>
    </WakeProvider>
  );
}
