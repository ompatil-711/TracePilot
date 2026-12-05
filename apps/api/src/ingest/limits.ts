import type { ProjectKind } from "../db/entities/project.js";

export interface IngestLimit {
  perMinute: number;
  perDay: number;
}

export const INGEST_LIMITS: Record<ProjectKind, IngestLimit> = {
  owner: { perMinute: 600, perDay: 50_000 },
  demo: { perMinute: 120, perDay: 1_000 },
  tester: { perMinute: 20, perDay: 200 },
};

export const ALL_TESTERS_PER_DAY = 1_000;
