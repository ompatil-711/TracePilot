import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createOwner } from "../admin/bootstrap.js";
import { generateApiKey } from "../keys/api-key-format.js";
import { withDatabase } from "./run.js";

const { values } = parseArgs({
  options: {
    projects: { type: "string", default: "300" },
    issues: { type: "string", default: "2000" },
    events: { type: "string", default: "200000" },
  },
});
const args = z
  .object({
    projects: z.coerce.number().int().min(1).max(1000),
    issues: z.coerce.number().int().min(1).max(50_000),
    events: z.coerce.number().int().min(0).max(2_000_000),
  })
  .parse(values);

export const BENCH_OUTPUT = new URL("../../../../.local/bench/setup.json", import.meta.url);
const OWNER = { email: "bench-owner@example.com", password: "bench-only-password-1" };

await withDatabase(async (db) => {
  const rows = await db.query<{ name: string }[]>("SELECT current_database() AS name");
  const name = rows[0]?.name ?? "";
  if (!name.endsWith("_bench"))
    throw new Error(`Refusing to reset "${name}": not a bench database`);

  await db.runMigrations({ transaction: "each" });
  await db.query(
    `TRUNCATE events, issues, ai_explanations, issue_notes, api_keys, project_members,
              audit_log, usage_counters, refresh_tokens, invites, projects, users CASCADE`,
  );
  const owner = await createOwner(db, OWNER);

  const keys: string[] = [];
  for (let index = 0; index < args.projects; index += 1) {
    const [project] = await db.query<{ id: string }[]>(
      `INSERT INTO projects (name, slug, kind, retention_days, created_by)
       VALUES ($1, $2, 'owner', 30, $3) RETURNING id`,
      [`Load ${index}`, `load-${index}`, owner.id],
    );
    await db.query(
      "INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')",
      [project!.id, owner.id],
    );
    const key = generateApiKey();
    await db.query(
      "INSERT INTO api_keys (project_id, name, prefix, key_hash) VALUES ($1, 'bench', $2, $3)",
      [project!.id, key.prefix, key.hash],
    );
    keys.push(key.key);
  }

  const [big] = await db.query<{ id: string }[]>(
    `INSERT INTO projects (name, slug, kind, retention_days, created_by)
     VALUES ('Big history', 'big-history', 'owner', 30, $1) RETURNING id`,
    [owner.id],
  );
  const bigId = big!.id;
  await db.query(
    "INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')",
    [bigId, owner.id],
  );
  await db.query(
    `INSERT INTO issues (project_id, fingerprint, title, type, culprit, level, status,
                         first_seen, last_seen, event_count)
     SELECT $1, md5('issue' || n) || md5('fp' || n), 'TypeError: case ' || n, 'TypeError',
            'src/case' || (n % 40) || '.ts', 'error',
            (ARRAY['open','open','open','resolved','ignored'])[1 + n % 5],
            now() - interval '29 days', now() - (n % 1440) * interval '1 minute', 0
       FROM generate_series(1, $2::int) AS n`,
    [bigId, args.issues],
  );
  await db.query(
    `WITH ids AS (SELECT array_agg(id ORDER BY fingerprint) AS list FROM issues WHERE project_id = $1)
     INSERT INTO events (project_id, issue_id, event_id, occurred_at, level, message, stack,
                         context, tags, environment, release)
     SELECT $1, ids.list[1 + (n * 7919) % $3::int], gen_random_uuid(),
            now() - (n % 40000) * interval '1 minute', 'error',
            'Cannot read properties of undefined (case ' || n % 997 || ')',
            '[{"file":"/srv/app/src/checkout.ts","function":"applyCoupon","line":42,"inApp":true}]',
            '{"route":"POST /checkout"}', '{"region":"ap-south-1"}', 'production',
            '1.' || (n % 12)
       FROM generate_series(1, $2::int) AS n, ids`,
    [bigId, args.events, args.issues],
  );
  await db.query(
    `UPDATE issues i SET event_count = c.n
       FROM (SELECT issue_id, count(*)::int AS n FROM events GROUP BY issue_id) c
      WHERE i.id = c.issue_id`,
  );
  await db.query("ANALYZE");

  await mkdir(new URL(".", BENCH_OUTPUT), { recursive: true });
  await writeFile(
    BENCH_OUTPUT,
    JSON.stringify({ owner: OWNER, bigProjectId: bigId, keys }),
    "utf8",
  );
  console.log(
    `Bench database ready: ${args.projects} load projects, ${args.issues} issues and ${args.events} events in the big project`,
  );
});
