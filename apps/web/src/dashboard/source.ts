import { createContext, useContext } from "react";
import {
  demoApi,
  projectsApi,
  type Project,
  type Issue,
  type IssueDetail,
  type IssueNote,
  type IssuePage,
  type IssueQuery,
  type ExplainResult,
  type ExplainState,
  type ProjectStats,
  type SimilarResult,
  type StatusChange,
} from "../lib/endpoints";

export interface DashboardSource {
  kind: "demo" | "project";
  name: string;
  basePath: string;
  key: readonly unknown[];
  stats: () => Promise<ProjectStats>;
  issues: (query?: IssueQuery) => Promise<IssuePage>;
  issue: (issueId: string) => Promise<IssueDetail>;
  similar?: (issueId: string) => Promise<SimilarResult>;
  explainState?: (issueId: string) => Promise<ExplainState>;
  explain?: (issueId: string) => Promise<ExplainResult>;
  canAct: boolean;
  hints: boolean;
  noteMax: number;
  notesNotice: string | null;
  setStatus: (issueId: string, change: StatusChange) => Promise<{ issue: Issue }>;
  addNote: (issueId: string, body: string) => Promise<{ note: IssueNote }>;
}

export const PROJECT_NOTE_MAX = 2000;

export const demoSource: DashboardSource = {
  kind: "demo",
  name: "Sample shop",
  basePath: "/demo",
  key: ["demo"],
  stats: demoApi.stats,
  issues: (query) => demoApi.issues(query),
  issue: demoApi.issue,
  similar: demoApi.similar,
  explainState: demoApi.explainState,
  canAct: true,
  hints: true,
  noteMax: 500,
  notesNotice:
    "Demo notes are visible to every visitor and cleared each night. Do not write anything private.",
  setStatus: demoApi.setStatus,
  addNote: demoApi.addNote,
};

export function projectBasePath(projectId: string): string {
  return `/app/projects/${encodeURIComponent(projectId)}`;
}

export function projectSource(project: Project): DashboardSource {
  const id = project.id;
  return {
    kind: "project",
    name: project.name,
    basePath: projectBasePath(id),
    key: ["project", id],
    stats: () => projectsApi.stats(id),
    issues: (query) => projectsApi.issues(id, query),
    issue: (issueId) => projectsApi.issue(id, issueId),
    similar: (issueId) => projectsApi.similar(id, issueId),
    explainState: (issueId) => projectsApi.explainState(id, issueId),
    explain: (issueId) => projectsApi.explain(id, issueId),
    canAct: project.role !== "viewer",
    hints: false,
    noteMax: PROJECT_NOTE_MAX,
    notesNotice: null,
    setStatus: (issueId, change) => projectsApi.setStatus(id, issueId, change),
    addNote: (issueId, body) => projectsApi.addNote(id, issueId, body),
  };
}

export const SourceContext = createContext<DashboardSource | null>(null);

export function useSource(): DashboardSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error("useSource needs a SourceContext provider");
  return source;
}

export function issuePath(source: DashboardSource, issueId: string): string {
  return `${source.basePath}/issues/${encodeURIComponent(issueId)}`;
}
