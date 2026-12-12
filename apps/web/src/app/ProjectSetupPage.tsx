import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ErrorState } from "../dashboard/ErrorState";
import { issuePath, useSource } from "../dashboard/source";
import { projectsApi, type CreatedKey } from "../lib/endpoints";
import { CreateKeyForm, keysQueryKey, NewKeyReveal } from "./keys";
import { projectInfoKey } from "./ProjectLayout";
import { keySetup, sdkSnippet, TEST_ERROR_SNIPPET } from "./settings-logic";

const POLL_MS = 3000;
const FIRST_EVENT = { status: "all", sort: "first_seen", limit: 1 } as const;

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  const id = `setup-step-${number}`;
  return (
    <section aria-labelledby={id} className="card p-5 sm:p-6">
      <h2 id={id} className="flex items-center gap-3 text-[18px] text-ink">
        <span
          aria-hidden="true"
          className="inline-flex size-7 items-center justify-center rounded-full border border-rule-strong text-[13px] text-ink-soft"
        >
          {number}
        </span>
        <span>
          <span className="sr-only">Step {number}: </span>
          {title}
        </span>
      </h2>
      <div className="mt-4 text-[14px] text-ink-soft">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded-md border border-rule bg-paper p-4 text-[13px] leading-[1.7] text-ink">
      <code>{children}</code>
    </pre>
  );
}

function KeyStep({ projectId, service }: { projectId: string; service: string }) {
  const [created, setCreated] = useState<CreatedKey | null>(null);
  const keys = useQuery({
    queryKey: keysQueryKey(projectId),
    queryFn: () => projectsApi.keys(projectId),
  });
  const state = keySetup(keys.data?.keys);

  if (created) return <NewKeyReveal created={created} service={service} />;
  if (keys.isError) return <ErrorState error={keys.error} onRetry={() => void keys.refetch()} />;
  if (state === "loading") {
    return <div aria-busy="true" className="h-10 animate-pulse rounded-md bg-sheet-strong" />;
  }

  return (
    <>
      <p className="mb-4">
        {state === "has-key"
          ? "This project already has an active key. Use it, or create one for this app."
          : state === "all-revoked"
            ? "All keys of this project are revoked, so nothing can send errors. Create a new one."
            : "Your app sends errors with this key. It is shown only once."}
      </p>
      <CreateKeyForm projectId={projectId} onCreated={setCreated} defaultName="production" />
    </>
  );
}

function FirstEvent() {
  const source = useSource();
  const first = useQuery({
    queryKey: [...source.key, "issues", "first-event"],
    queryFn: () => source.issues(FIRST_EVENT),
    refetchInterval: (query) => ((query.state.data?.issues.length ?? 0) > 0 ? false : POLL_MS),
  });
  const issue = first.data?.issues[0];

  if (first.isError) {
    return <ErrorState error={first.error} onRetry={() => void first.refetch()} />;
  }

  return (
    <div
      role="status"
      className={`mt-4 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 ${
        issue ? "border-ok/50 bg-ok-wash" : "border-rule-strong bg-sheet"
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-2.5 rounded-full ${issue ? "bg-ok" : "animate-pulse bg-ink-soft"}`}
      />
      {issue ? (
        <>
          <span className="text-ink">First error received.</span>
          <Link to={issuePath(source, issue.id)} className="link text-ink">
            Open it
          </Link>
        </>
      ) : (
        <span>Waiting for your first error… this updates by itself.</span>
      )}
    </div>
  );
}

export function ProjectSetupPage() {
  const { projectId = "" } = useParams();
  const info = useQuery({
    queryKey: projectInfoKey(projectId),
    queryFn: () => projectsApi.get(projectId),
  });
  const project = info.data?.project;

  if (!project) {
    return info.isError ? (
      <ErrorState error={info.error} onRetry={() => void info.refetch()} />
    ) : null;
  }

  if (project.role !== "owner") {
    return (
      <div className="max-w-2xl text-[15px] text-ink-soft">
        <h1 className="text-[28px] text-ink">Set up</h1>
        <p className="mt-3">Only project owners can create keys. Ask the owner for one.</p>
      </div>
    );
  }

  return (
    <>
      <header className="mb-8">
        <p className="text-[13px] text-ink-soft">{project.name}</p>
        <h1 className="mt-1 text-[clamp(28px,3vw,36px)] text-ink">Set up your app</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-ink-soft">
          Three steps for a Node.js app on Express. Your first error shows up here as soon as it
          arrives.
        </p>
      </header>
      <div className="grid max-w-3xl gap-6">
        <Step number={1} title="Create an API key">
          <KeyStep projectId={project.id} service={project.name} />
        </Step>
        <Step number={2} title="Add the SDK">
          <p>Install the package:</p>
          <Code>npm install tracepilot-node</Code>
          <p className="mt-2 text-[13px]">
            Not on npm yet. Until it is published, install the packed files you were given.
          </p>
          <p className="mt-4">
            Then start it before your routes, and add the error handler after them:
          </p>
          <Code>{sdkSnippet(window.location.origin, project.name)}</Code>
        </Step>
        <Step number={3} title="Send a test error">
          <p>Run this once anywhere in your app, or just let a real error happen:</p>
          <Code>{TEST_ERROR_SNIPPET}</Code>
          <FirstEvent />
        </Step>
      </div>
    </>
  );
}
