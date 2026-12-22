import { Link, NavLink, Outlet, ScrollRestoration } from "react-router";
import { useSession, wasSignedIn } from "../auth/session";
import { useScrolled } from "../lib/use-reveal";
import { useWake, WakeProvider } from "../wake/WakeProvider";
import { Logo, LogoMark } from "./Logo";

const SOURCE = "https://github.com/ompatil-711/TracePilot";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-9 items-center rounded-full px-3 text-[14px] whitespace-nowrap transition-colors duration-150 ${
    isActive ? "text-ink" : "text-ink-soft hover:bg-sheet-strong hover:text-ink"
  }`;

function useSignedIn(): boolean {
  const { phase } = useWake();
  const session = useSession(phase === "ready" && wasSignedIn());
  return Boolean(session.data);
}

function DashboardLink() {
  const signedIn = useSignedIn();
  return (
    <NavLink
      to={signedIn ? "/app" : "/demo/overview"}
      className={(state) => `${navClass(state)} max-[400px]:hidden`}
    >
      Dashboard
    </NavLink>
  );
}

function AccountLink() {
  const signedIn = useSignedIn();
  return signedIn ? null : (
    <NavLink to="/login" className={navClass}>
      Log in
    </NavLink>
  );
}

export function Layout() {
  const scrolled = useScrolled();
  return (
    <WakeProvider>
      <div className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
        >
          Skip to content
        </a>
        <header
          className={`sticky top-0 z-40 border-b transition-colors duration-300 ${
            scrolled ? "border-rule bg-paper/85 backdrop-blur-md" : "border-transparent bg-paper"
          }`}
        >
          <nav aria-label="Main" className="page flex min-h-16 items-center gap-4">
            <Link to="/" className="mr-auto inline-flex min-h-10 items-center">
              <Logo />
            </Link>
            <div className="flex items-center gap-1">
              <NavLink to="/" end className={(state) => `${navClass(state)} max-md:hidden`}>
                Home
              </NavLink>
              <NavLink to="/demo" end className={navClass}>
                Demo
              </NavLink>
              <DashboardLink />
              <a href={SOURCE} className={`${navClass({ isActive: false })} max-md:hidden`}>
                GitHub
              </a>
              <AccountLink />
              <span aria-hidden="true" className="mx-2 h-4 w-px bg-rule-strong max-md:hidden" />
              <Link
                to="/demo"
                className="btn btn-primary min-h-9 px-3.5 text-[13px] whitespace-nowrap max-md:hidden"
              >
                Try the demo
              </Link>
            </div>
          </nav>
        </header>
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        <ScrollRestoration />
        <footer className="border-t border-rule">
          <div className="page flex flex-col gap-3 py-8 text-[14px] text-ink-soft sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2.5">
              <LogoMark className="size-6" />© 2026 Om Patil. The demo runs a sample shop on the
              live TracePilot pipeline.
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
