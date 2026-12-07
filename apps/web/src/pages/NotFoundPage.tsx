import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
      <h1 className="text-[clamp(36px,4.4vw,56px)] leading-[1.05]">Page not found</h1>
      <p className="mt-4 text-ink-soft">
        Nothing lives at this address.{" "}
        <Link to="/" className="link text-ink">
          Go to the overview
        </Link>
      </p>
    </section>
  );
}
