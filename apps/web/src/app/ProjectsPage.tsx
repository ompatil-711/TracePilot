import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { authProblem, PROJECT_NAME_MAX, projectNameProblem } from "../auth/auth-logic";
import { SESSION_KEY, useSession } from "../auth/session";
import { ErrorState } from "../dashboard/ErrorState";
import { projectsApi, type Project } from "../lib/endpoints";
import { projectBasePath } from "../dashboard/source";

export const PROJECTS_KEY = ["project", "list"] as const;

function ProjectRow({ project }: { project: Project }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-4">
      <Link
        to={projectBasePath(project.id)}
        className="min-w-0 flex-1 truncate text-[16px] text-ink hover:underline"
      >
        {project.name}
      </Link>
      <span className="text-[13px] text-ink-soft">
        {project.role} · keeps errors {project.retentionDays} days
      </span>
    </li>
  );
}

function CreateProject({ blocked }: { blocked: string | null }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const problem = projectNameProblem(name);

  const create = useMutation({
    mutationFn: () => projectsApi.create(name.trim()),
    onSuccess: async ({ project }) => {
      await queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      void navigate(`${projectBasePath(project.id)}/settings`);
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (problem || blocked) return;
    create.mutate();
  }

  const shown = touched ? problem : null;

  return (
    <form onSubmit={onSubmit} noValidate className="card mt-8 p-5 sm:p-6" aria-label="New project">
      <h2 className="text-[18px] text-ink">New project</h2>
      {blocked ? (
        <p className="mt-2 text-[14px] text-ink-soft">{blocked}</p>
      ) : (
        <>
          <label htmlFor="project-name" className="mt-4 block text-[13px] text-ink-soft">
            Project name
          </label>
          <div className="mt-1 flex flex-wrap gap-3">
            <input
              id="project-name"
              value={name}
              maxLength={PROJECT_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={shown ? true : undefined}
              aria-describedby={shown ? "project-name-error" : undefined}
              placeholder="Shop API"
              className="h-10 min-w-0 flex-1 rounded-md border border-rule-strong bg-paper px-3 text-[14px] text-ink"
            />
            <button
              type="submit"
              disabled={create.isPending}
              className="btn btn-primary disabled:opacity-60"
            >
              {create.isPending ? "Creating…" : "Create project"}
            </button>
          </div>
          {shown ? (
            <p id="project-name-error" className="mt-2 text-[13px] text-signal">
              {shown}
            </p>
          ) : null}
          {create.isError ? (
            <p role="alert" className="mt-2 text-[13px] text-signal">
              {authProblem(create.error)}
            </p>
          ) : null}
        </>
      )}
    </form>
  );
}

export function ProjectsPage() {
  const session = useSession();
  const projects = useQuery({ queryKey: PROJECTS_KEY, queryFn: projectsApi.list });
  const user = session.data?.user;
  const list = projects.data?.projects ?? [];
  const testerHasOne =
    user?.role === "tester" && list.some((project) => project.role === "owner")
      ? "Tester accounts can have one project."
      : null;

  return (
    <section className="page py-10 sm:py-14">
      <header className="mb-6">
        <h1 className="text-[clamp(28px,3vw,36px)] text-ink">Your projects</h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          Each project has its own issues, API keys and limits.
        </p>
      </header>
      <section aria-label="Project list" className="card px-5 sm:px-6">
        {projects.isPending ? (
          <div aria-busy="true" aria-label="Loading projects" className="grid gap-3 py-5">
            {[0, 1].map((row) => (
              <div key={row} className="h-10 animate-pulse rounded-md bg-sheet-strong" />
            ))}
          </div>
        ) : projects.isError ? (
          <div className="py-6">
            <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <p className="py-6 text-[15px] text-ink-soft">
            No projects yet. Create one below to get an API key.
          </p>
        ) : (
          <ul className="divide-y divide-rule">
            {list.map((project) => (
              <ProjectRow key={project.id} project={project} />
            ))}
          </ul>
        )}
      </section>
      <CreateProject blocked={testerHasOne} />
    </section>
  );
}
