import { createContext, useContext } from "react";
import {
  demoApi,
  type Issue,
  type IssueDetail,
  type IssueNote,
  type IssuePage,
  type IssueQuery,
  type ProjectStats,
  type StatusChange,
} from "../lib/endpoints";

export interface DashboardSource {
  name: string;
  basePath: string;
  key: readonly unknown[];
  stats: () => Promise<ProjectStats>;
  issues: (query?: IssueQuery) => Promise<IssuePage>;
  issue: (issueId: string) => Promise<IssueDetail>;
  canAct: boolean;
  hints: boolean;
  noteMax: number;
  notesNotice: string | null;
  setStatus: (issueId: string, change: StatusChange) => Promise<{ issue: Issue }>;
  addNote: (issueId: string, body: string) => Promise<{ note: IssueNote }>;
}

export const demoSource: DashboardSource = {
  name: "Sample shop",
  basePath: "/demo",
  key: ["demo"],
  stats: demoApi.stats,
  issues: (query) => demoApi.issues(query),
  issue: demoApi.issue,
  canAct: true,
  hints: true,
  noteMax: 500,
  notesNotice:
    "Demo notes are visible to every visitor and cleared each night. Do not write anything private.",
  setStatus: demoApi.setStatus,
  addNote: demoApi.addNote,
};

export const SourceContext = createContext<DashboardSource | null>(null);

export function useSource(): DashboardSource {
  const source = useContext(SourceContext);
  if (!source) throw new Error("useSource needs a SourceContext provider");
  return source;
}

export function issuePath(source: DashboardSource, issueId: string): string {
  return `${source.basePath}/issues/${encodeURIComponent(issueId)}`;
}
