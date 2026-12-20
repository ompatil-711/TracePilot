import type { DataSource } from "typeorm";
import { ISSUE_STATUSES, type IssueStatus } from "../db/entities/issue.js";
import { notFound } from "../http/errors.js";

export const SIMILAR_LIMIT = 5;
export const MIN_SIMILARITY = 0.89;
export const RESOLUTION_PREVIEW = 300;

export interface SimilarIssue {
  id: string;
  title: string;
  type: string;
  culprit: string | null;
  level: string;
  status: IssueStatus;
  lastSeen: string;
  eventCount: number;
  similarity: number;
  resolution: string | null;
}

export interface SimilarResult {
  embedded: boolean;
  minSimilarity: number;
  similar: SimilarIssue[];
}

interface SimilarRow {
  id: string;
  title: string;
  type: string;
  culprit: string | null;
  level: string;
  status: string;
  last_seen: Date;
  event_count: number;
  similarity: number | string;
  resolution: string | null;
}

export function preview(text: string | null, max = RESOLUTION_PREVIEW): string | null {
  if (text === null) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length === 0) return null;
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function toStatus(value: string): IssueStatus {
  return (ISSUE_STATUSES as readonly string[]).includes(value) ? (value as IssueStatus) : "open";
}

export async function findSimilarIssues(
  db: DataSource,
  projectId: string,
  issueId: string,
  options: { limit?: number; minSimilarity?: number } = {},
): Promise<SimilarResult> {
  const limit = options.limit ?? SIMILAR_LIMIT;
  const minSimilarity = options.minSimilarity ?? MIN_SIMILARITY;
  const source: { embedded: boolean }[] = await db.query(
    `SELECT embedding IS NOT NULL AS embedded FROM issues WHERE id = $1 AND project_id = $2`,
    [issueId, projectId],
  );
  const [found] = source;
  if (!found) throw notFound("Issue not found");
  if (!found.embedded) return { embedded: false, minSimilarity, similar: [] };

  const rows: SimilarRow[] = await db.query(
    `SELECT near.id, near.title, near.type, near.culprit, near.level, near.status,
            near.last_seen, near.event_count, near.similarity,
            (SELECT n.body FROM issue_notes n
              WHERE n.issue_id = near.id AND n.project_id = near.project_id
                AND n.kind = 'resolution'
              ORDER BY n.created_at DESC, n.id DESC
              LIMIT 1) AS resolution
       FROM (
         SELECT i.id, i.project_id, i.title, i.type, i.culprit, i.level, i.status,
                i.last_seen, i.event_count,
                1 - (i.embedding <=> t.embedding) AS similarity,
                i.embedding <=> t.embedding AS distance
           FROM issues t
           JOIN issues i
             ON i.project_id = t.project_id
            AND i.id <> t.id
            AND i.embedding IS NOT NULL
            AND i.embedding_model = t.embedding_model
          WHERE t.id = $1 AND t.project_id = $2
          ORDER BY distance
          LIMIT $3
       ) near
      WHERE near.similarity >= $4
      ORDER BY near.distance, near.id`,
    [issueId, projectId, limit, minSimilarity],
  );

  return {
    embedded: true,
    minSimilarity,
    similar: rows.map((row) => ({
      id: row.id,
      title: row.title,
      type: row.type,
      culprit: row.culprit,
      level: row.level,
      status: toStatus(row.status),
      lastSeen: new Date(row.last_seen).toISOString(),
      eventCount: row.event_count,
      similarity: Math.round(Number(row.similarity) * 1000) / 1000,
      resolution: preview(row.resolution),
    })),
  };
}
