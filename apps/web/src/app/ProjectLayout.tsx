import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link, Outlet, useParams } from "react-router";
import { DashboardNav } from "../dashboard/DashboardNav";
import { ErrorState } from "../dashboard/ErrorState";
import { projectBasePath, projectSource, SourceContext } from "../dashboard/source";
import { ApiError } from "../lib/api";
import { projectsApi } from "../lib/endpoints";

export function projectInfoKey(projectId: string) {
  return ["project", projectId, "info"] as const;
}

export function ProjectLayout() {
  const { projectId = "" } = useParams();
  const info = useQuery({
    queryKey: projectInfoKey(projectId),
    queryFn: () => projectsApi.get(projectId),
    retry: false,
  });
  const project = info.data?.project;
  const source = useMemo(() => (project ? projectSource(project) : null), [project]);

  if (info.isPending) {
    return (
      <section className="page py-10 sm:py-14">
        <div aria-busy="true" aria-label="Loading the project" className="grid gap-4">
          <div className="h-8 w-1/3 animate-pulse rounded-md bg-sheet-strong" />
          <div className="h-64 animate-pulse rounded-lg bg-sheet" />
        </div>
      </section>
    );
  }

  if (info.isError || !project || !source) {
    const missing =
      info.error instanceof ApiError && (info.error.status === 404 || info.error.status === 400);
    return (
      <section className="page py-10 sm:py-14">
        {missing ? (
          <div className="max-w-2xl text-[15px] text-ink-soft">
            <h1 className="text-[28px] text-ink">Project not found</h1>
            <p className="mt-3">It may have been deleted, or you are not a member of it.</p>
            <Link to="/app" className="btn btn-primary mt-6">
              Your projects
            </Link>
          </div>
        ) : (
          <ErrorState error={info.error} onRetry={() => void info.refetch()} />
        )}
      </section>
    );
  }

  const base = projectBasePath(project.id);
  const tabs = [
    { to: "/app", label: "All projects", end: true },
    { to: base, label: "Overview", end: true },
    { to: `${base}/issues`, label: "Issues" },
    ...(project.role === "owner"
      ? [
          { to: `${base}/setup`, label: "Set up" },
          { to: `${base}/settings`, label: "Settings" },
        ]
      : []),
  ];

  return (
    <SourceContext value={source}>
      <DashboardNav label={project.name} tabs={tabs} />
      <section className="page py-10 sm:py-14">
        <Outlet />
      </section>
    </SourceContext>
  );
}
