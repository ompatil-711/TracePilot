import { Link } from "react-router";

export function HomePage() {
  return (
    <section className="max-w-2xl">
      <h1 className="text-4xl font-bold tracking-tight">See what broke, not a wall of logs.</h1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
        TracePilot collects your app&apos;s errors, groups repeats into one issue, and hides
        passwords and tokens before anything is stored.
      </p>
      <Link
        to="/demo"
        className="mt-8 inline-block rounded-lg bg-brand-600 px-5 py-3 font-semibold text-white hover:bg-brand-700"
      >
        Try the demo
      </Link>
    </section>
  );
}
