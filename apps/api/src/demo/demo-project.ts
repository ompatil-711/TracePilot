import { IsNull, type DataSource } from "typeorm";
import { ApiKey } from "../db/entities/api-key.js";
import { Project } from "../db/entities/project.js";
import { generateApiKey } from "../keys/api-key-format.js";

export const DEMO_SLUG = "sample-shop";
export const DEMO_RETENTION_DAYS = 14;

export async function ensureDemoProject(db: DataSource): Promise<Project> {
  await db.query(
    `INSERT INTO projects (name, slug, kind, retention_days)
     VALUES ('Sample Shop (demo)', $1, 'demo', $2)
     ON CONFLICT (slug) DO NOTHING`,
    [DEMO_SLUG, DEMO_RETENTION_DAYS],
  );
  const project = await db.getRepository(Project).findOneByOrFail({ slug: DEMO_SLUG });
  if (project.kind !== "demo") {
    throw new Error(`Project "${DEMO_SLUG}" exists but is not the demo project`);
  }
  return project;
}

export function findDemoProject(db: DataSource): Promise<Project | null> {
  return db.getRepository(Project).findOneBy({ slug: DEMO_SLUG, kind: "demo" });
}

export async function rotateDemoKey(db: DataSource, projectId: string): Promise<string> {
  const key = generateApiKey();
  await db.transaction(async (manager) => {
    await manager.update(ApiKey, { projectId, revokedAt: IsNull() }, { revokedAt: new Date() });
    await manager.insert(ApiKey, {
      projectId,
      name: "Demo (server only)",
      prefix: key.prefix,
      keyHash: key.hash,
      lastUsedAt: null,
      revokedAt: null,
    });
  });
  return key.key;
}
