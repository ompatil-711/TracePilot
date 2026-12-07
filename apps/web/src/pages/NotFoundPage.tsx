import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section className="page py-24 text-center">
      <p className="font-mono text-[14px] text-signal">404</p>
      <h1 className="hero-title mt-3 text-[clamp(36px,4.4vw,56px)] leading-[1.05]">
        Page not found
      </h1>
      <p className="mt-4 text-ink-soft">Nothing lives at this address.</p>
      <Link to="/" className="btn btn-secondary mt-8">
        Go to the overview
      </Link>
    </section>
  );
}
