import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { authProblem, PROJECT_NAME_MAX, projectNameProblem } from "../auth/auth-logic";
import { SESSION_KEY, useSession } from "../auth/session";
import { ErrorState } from "../dashboard/ErrorState";
import { projectsApi, type Project } from "../lib/endpoints";
import { projectBasePath } from "../dashboard/source";

export const PROJECTS_KEY = ["project", "list"] as const;

const ROLE_LABEL: Record<Project["role"], string> = {
  owner: "Owner",
  member: "Member",
  viewer: "Viewer",
};

function ProjectCard({ project }: { project: Project }) {
  const nameId = `project-${project.id}-name`;
  const metaId = `project-${project.id}-meta`;
  return (
    <li>
      <Link
        to={projectBasePath(project.id)}
        aria-labelledby={nameId}
        aria-describedby={metaId}
        className="card lift group flex h-full flex-col gap-4 p-5 hover:-translate-y-px sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-md border border-rule-strong bg-sheet-strong text-[15px] text-ink"
          >
            {project.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={nameId} className="truncate text-[17px] text-ink">
              {project.name}
            </h2>
            <p className="truncate font-mono text-[12px] text-ink-soft">{project.slug}</p>
          </div>
          <span
            aria-hidden="true"
            className="mt-1 text-[18px] text-ink-soft transition-transform duration-150 group-hover:translate-x-1 group-hover:text-ink"
          >
            →
          </span>
        </div>
        <div id={metaId} className="flex flex-wrap gap-2">
          <span className="pill py-0.5 text-[12px]">{ROLE_LABEL[project.role]}</span>
          {project.kind === "tester" ? (
            <span className="pill py-0.5 text-[12px]">Tester project</span>
          ) : null}
          <span className="pill py-0.5 text-[12px]">Keeps errors {project.retentionDays} days</span>
        </div>
        <p className="mt-auto text-[13px] text-ink-soft group-hover:text-ink">Open dashboard</p>
      </Link>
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
      void navigate(`${projectBasePath(project.id)}/setup`);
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
    <form
      onSubmit={onSubmit}
      noValidate
      className="mt-10 rounded-lg border border-dashed border-rule-strong p-5 sm:p-6"
      aria-label="New project"
    >
      <h2 className="text-[18px] text-ink">New project</h2>
      <p className="mt-1 text-[14px] text-ink-soft">
        Each project has its own issues, API keys and limits.
      </p>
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
      <header className="mb-8">
        <h1 className="text-[clamp(28px,3vw,36px)] text-ink">Your projects</h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          Pick a project to see its issues, or create a new one below.
        </p>
      </header>
      <section aria-label="Project list">
        {projects.isPending ? (
          <div
            aria-busy="true"
            aria-label="Loading projects"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          >
            {[0, 1].map((row) => (
              <div key={row} className="card h-40 animate-pulse bg-sheet-strong" />
            ))}
          </div>
        ) : projects.isError ? (
          <div className="card p-6">
            <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <p className="card p-6 text-[15px] text-ink-soft">
            No projects yet. Create one below to get an API key.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </ul>
        )}
      </section>
      <CreateProject blocked={testerHasOne} />
    </section>
  );
}
