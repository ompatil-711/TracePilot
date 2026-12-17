import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { PROJECT_NAME_MAX, projectNameProblem } from "../auth/auth-logic";
import { SESSION_KEY } from "../auth/session";
import { ErrorState } from "../dashboard/ErrorState";
import { projectsApi, type ApiKeyView, type CreatedKey, type Project } from "../lib/endpoints";
import { timeAgo } from "../lib/time";
import { useNow } from "../lib/use-now";
import { projectInfoKey } from "./ProjectLayout";
import { PROJECTS_KEY } from "./ProjectsPage";
import { LiveAiPanel } from "./LiveAiPanel";
import { CreateKeyForm, INPUT, keysQueryKey, NewKeyReveal, Problem } from "./keys";
import { deleteConfirmed, keyState, sortKeys } from "./settings-logic";

function Block({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const id = `settings-${title.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="card p-5 sm:p-6">
      <h2 id={id} className="text-[18px] text-ink">
        {title}
      </h2>
      <p className="mt-1 text-[14px] text-ink-soft">{lead}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function RenameProject({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(project.name);
  const problem = projectNameProblem(name);
  const unchanged = name.trim() === project.name;

  const rename = useMutation({
    mutationFn: () => projectsApi.rename(project.id, name.trim()),
    onSuccess: (data) => {
      queryClient.setQueryData(projectInfoKey(project.id), data);
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
      void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!problem && !unchanged) rename.mutate();
  }

  return (
    <Block
      title="Project"
      lead={`Errors are kept for ${project.retentionDays} days, then deleted.`}
    >
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor="rename-project" className="block text-[13px] text-ink-soft">
          Name
        </label>
        <div className="mt-1 flex flex-wrap gap-3">
          <input
            id="rename-project"
            value={name}
            maxLength={PROJECT_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "rename-project-error" : undefined}
            className={INPUT}
          />
          <button
            type="submit"
            disabled={rename.isPending || unchanged || Boolean(problem)}
            className="btn btn-secondary disabled:opacity-60"
          >
            {rename.isPending ? "Saving…" : "Save name"}
          </button>
        </div>
        {problem ? (
          <p id="rename-project-error" className="mt-2 text-[13px] text-signal">
            {problem}
          </p>
        ) : null}
        {rename.isSuccess && unchanged ? (
          <p role="status" className="mt-2 text-[13px] text-ok">
            Name saved.
          </p>
        ) : null}
        {rename.isError ? <Problem error={rename.error} /> : null}
      </form>
    </Block>
  );
}

function KeyRow({
  projectId,
  apiKey,
  now,
}: {
  projectId: string;
  apiKey: ApiKeyView;
  now: number;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const revoked = keyState(apiKey) === "revoked";

  const revoke = useMutation({
    mutationFn: () => projectsApi.revokeKey(projectId, apiKey.id),
    onSuccess: () => {
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: keysQueryKey(projectId) });
    },
  });

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] text-ink">{apiKey.name}</p>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            <span className="font-mono">{apiKey.prefix}…</span> · created{" "}
            {timeAgo(apiKey.createdAt, now)} ·{" "}
            {apiKey.lastUsedAt ? `last used ${timeAgo(apiKey.lastUsedAt, now)}` : "never used"}
          </p>
        </div>
        {revoked ? (
          <span className="rounded-full border border-rule-strong px-2 py-px text-[12px] text-ink-soft">
            revoked
          </span>
        ) : confirming ? null : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="btn btn-danger min-h-9 px-3 text-[13px]"
          >
            Revoke
          </button>
        )}
      </div>
      {confirming && !revoked ? (
        <div
          role="group"
          aria-label={`Revoke ${apiKey.name}`}
          className="mt-3 rounded-md border border-signal/40 p-3"
        >
          <p className="text-[13px] text-ink">
            Apps using this key stop sending errors at once. This cannot be undone.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate()}
              className="btn btn-danger min-h-9 px-3 text-[13px] disabled:opacity-60"
            >
              {revoke.isPending ? "Revoking…" : "Yes, revoke it"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="btn btn-secondary min-h-9 px-3 text-[13px]"
            >
              Cancel
            </button>
          </div>
          {revoke.isError ? <Problem error={revoke.error} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function ApiKeys({ project }: { project: Project }) {
  const now = useNow(30_000);
  const [created, setCreated] = useState<CreatedKey | null>(null);
  const keys = useQuery({
    queryKey: keysQueryKey(project.id),
    queryFn: () => projectsApi.keys(project.id),
  });

  const list = sortKeys(keys.data?.keys ?? []);

  return (
    <Block
      title="API keys"
      lead="Your app sends errors with one of these keys. Revoke a key if it leaks."
    >
      {created ? (
        <NewKeyReveal created={created} service={project.name} onDone={() => setCreated(null)} />
      ) : (
        <CreateKeyForm projectId={project.id} onCreated={setCreated} />
      )}
      <div className="mt-5 border-t border-rule">
        {keys.isPending ? (
          <div
            aria-busy="true"
            aria-label="Loading keys"
            className="mt-4 h-10 animate-pulse rounded-md bg-sheet-strong"
          />
        ) : keys.isError ? (
          <div className="pt-4">
            <ErrorState error={keys.error} onRetry={() => void keys.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <p className="pt-4 text-[14px] text-ink-soft">No keys yet.</p>
        ) : (
          <ul aria-label="Keys" className="divide-y divide-rule">
            {list.map((apiKey) => (
              <KeyRow key={apiKey.id} projectId={project.id} apiKey={apiKey} now={now} />
            ))}
          </ul>
        )}
      </div>
    </Block>
  );
}

function DeleteProject({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const confirmed = deleteConfirmed(typed, project.name);

  const remove = useMutation({
    mutationFn: () => projectsApi.remove(project.id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["project", project.id] });
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      void navigate("/app", { replace: true });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (confirmed) remove.mutate();
  }

  return (
    <Block
      title="Delete project"
      lead="Deletes the project with all its issues, events, notes and keys. This cannot be undone."
    >
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor="delete-confirm" className="block text-[13px] text-ink-soft">
          Type <span className="font-mono text-ink">{project.name}</span> to confirm
        </label>
        <div className="mt-1 flex flex-wrap gap-3">
          <input
            id="delete-confirm"
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
            className={INPUT}
          />
          <button
            type="submit"
            disabled={!confirmed || remove.isPending}
            className="btn btn-danger disabled:opacity-50"
          >
            {remove.isPending ? "Deleting…" : "Delete project"}
          </button>
        </div>
        {remove.isError ? <Problem error={remove.error} /> : null}
      </form>
    </Block>
  );
}

export function ProjectSettingsPage() {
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
        <h1 className="text-[28px] text-ink">Settings</h1>
        <p className="mt-3">Only project owners can change settings and keys.</p>
        <Link to="/app" className="btn btn-secondary mt-6">
          Your projects
        </Link>
      </div>
    );
  }

  return (
    <>
      <header className="mb-8">
        <h1 className="mt-1 text-[clamp(28px,3vw,36px)] text-ink">Settings</h1>
      </header>
      <div className="grid max-w-3xl gap-6">
        <RenameProject project={project} />
        <ApiKeys project={project} />
        {project.kind === "tester" ? <LiveAiPanel /> : null}
        <DeleteProject project={project} />
      </div>
    </>
  );
}
