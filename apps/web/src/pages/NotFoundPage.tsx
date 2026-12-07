import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section>
      <h1 className="text-3xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">
        This page does not exist.{" "}
        <Link to="/" className="text-brand-600 underline dark:text-brand-500">
          Go home
        </Link>
      </p>
    </section>
  );
}
