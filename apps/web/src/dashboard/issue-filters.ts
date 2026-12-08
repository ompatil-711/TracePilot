import type { IssueLevel, IssueQuery, IssueSort, IssueStatus } from "../lib/endpoints";

export const PAGE_SIZE = 25;
export const SEARCH_MAX = 100;

export const STATUS_OPTIONS = ["open", "resolved", "ignored", "all"] as const;
export const LEVEL_OPTIONS = ["error", "warning", "info"] as const;
export const SORT_OPTIONS = ["last_seen", "first_seen", "events"] as const;

export const SORT_LABELS: Record<IssueSort, string> = {
  last_seen: "Last seen",
  first_seen: "Newest",
  events: "Most events",
};

export interface IssueFilters {
  status: IssueStatus | "all";
  level: IssueLevel | null;
  release: string | null;
  q: string;
  sort: IssueSort;
}

export const DEFAULT_FILTERS: IssueFilters = {
  status: "open",
  level: null,
  release: null,
  q: "",
  sort: "last_seen",
};

function oneOf<T extends string>(options: readonly T[], value: string | null): T | null {
  return value !== null && (options as readonly string[]).includes(value) ? (value as T) : null;
}

export function filtersFrom(params: URLSearchParams): IssueFilters {
  const release = params.get("release")?.trim().slice(0, SEARCH_MAX) ?? "";
  return {
    status: oneOf(STATUS_OPTIONS, params.get("status")) ?? DEFAULT_FILTERS.status,
    level: oneOf(LEVEL_OPTIONS, params.get("level")),
    release: release || null,
    q: (params.get("q") ?? "").slice(0, SEARCH_MAX),
    sort: oneOf(SORT_OPTIONS, params.get("sort")) ?? DEFAULT_FILTERS.sort,
  };
}

export function filtersToParams(filters: IssueFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status !== DEFAULT_FILTERS.status) params.set("status", filters.status);
  if (filters.level) params.set("level", filters.level);
  if (filters.release) params.set("release", filters.release);
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set("sort", filters.sort);
  return params;
}

export function toQuery(filters: IssueFilters): IssueQuery {
  return {
    status: filters.status,
    level: filters.level ?? undefined,
    release: filters.release ?? undefined,
    q: filters.q.trim() || undefined,
    sort: filters.sort,
    limit: PAGE_SIZE,
  };
}

export function isFiltered(filters: IssueFilters): boolean {
  return filtersToParams(filters).toString() !== "";
}
