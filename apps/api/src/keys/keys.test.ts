import express from "express";
import { pinoHttp } from "pino-http";
import request from "supertest";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../auth/crypto.js";
import { ApiKey } from "../db/entities/api-key.js";
import { AuditLog } from "../db/entities/audit-log.js";
import { ProjectMember } from "../db/entities/project-member.js";
import { Project } from "../db/entities/project.js";
import { errorHandler } from "../http/error-handler.js";
import { createTestDataSource, resetDatabase } from "../test/database.js";
import { createUser, errorOf, loginToken, silentLogger, testApp } from "../test/helpers.js";
import { generateApiKey, looksLikeApiKey } from "./api-key-format.js";
import { apiKeyOf, requireApiKey } from "./require-api-key.js";

interface KeyView {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

const PASSWORD = "correct-horse-battery";
let db: DataSource;
let app: ReturnType<typeof testApp>;
let ownerToken: string;
let viewerToken: string;
let strangerToken: string;
let project: Project;

beforeAll(async () => {
  db = createTestDataSource();
  await db.initialize();
  app = testApp(db);
});

afterAll(async () => {
  await db.destroy();
});

beforeEach(async () => {
  await resetDatabase(db);
  const owner = await createUser(db, { email: "rahul@example.com", password: PASSWORD });
  const viewer = await createUser(db, { email: "viewer@example.com", password: PASSWORD });
  await createUser(db, { email: "stranger@example.com", password: PASSWORD });
  project = await db
    .getRepository(Project)
    .save({ name: "ZenChat", slug: "zenchat", kind: "owner", createdById: owner.id });
  await db.getRepository(ProjectMember).save([
    { projectId: project.id, userId: owner.id, role: "owner" },
    { projectId: project.id, userId: viewer.id, role: "viewer" },
  ]);
  ownerToken = await loginToken(app, "rahul@example.com", PASSWORD);
  viewerToken = await loginToken(app, "viewer@example.com", PASSWORD);
  strangerToken = await loginToken(app, "stranger@example.com", PASSWORD);
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const keysPath = () => `/v1/projects/${project.id}/keys`;

async function createKey(name = "production") {
  const res = await request(app).post(keysPath()).set(auth(ownerToken)).send({ name });
  const body = res.body as { key: string; apiKey: KeyView };
  return { status: res.status, key: body.key, apiKey: body.apiKey };
}

describe("key format", () => {
  it("makes a tp_live_ key with a short prefix and a SHA-256 hash", () => {
    const { key, prefix, hash } = generateApiKey();
    expect(looksLikeApiKey(key)).toBe(true);
    expect(key.startsWith(prefix)).toBe(true);
    expect(prefix).toHaveLength("tp_live_".length + 6);
    expect(hash).toBe(sha256Hex(key));
    expect(generateApiKey().key).not.toBe(key);
  });
});

describe("managing keys", () => {
  it("shows the full key once and stores only its hash", async () => {
    const res = await createKey();
    expect(res.status).toBe(201);
    expect(looksLikeApiKey(res.key)).toBe(true);

    const stored = await db.getRepository(ApiKey).findOneByOrFail({ id: res.apiKey.id });
    expect(stored.keyHash).toBe(sha256Hex(res.key));
    expect(JSON.stringify(stored)).not.toContain(res.key);

    const list = await request(app).get(keysPath()).set(auth(ownerToken));
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(res.key);
    expect((list.body as { keys: KeyView[] }).keys[0]?.prefix).toBe(res.apiKey.prefix);
    expect(await db.getRepository(AuditLog).countBy({ action: "api_key.created" })).toBe(1);
  });

  it.each([
    ["viewer", () => viewerToken, 403],
    ["stranger", () => strangerToken, 404],
  ] as const)("a %s cannot list or create keys", async (_who, token, status) => {
    const list = await request(app).get(keysPath()).set(auth(token()));
    const create = await request(app).post(keysPath()).set(auth(token())).send({ name: "x" });
    expect(list.status).toBe(status);
    expect(create.status).toBe(status);
  });

  it("needs a login", async () => {
    const res = await request(app).get(keysPath());
    expect(res.status).toBe(401);
  });

  it("limits a tester project to one active key", async () => {
    await db.getRepository(Project).update({ id: project.id }, { kind: "tester" });
    expect((await createKey("first")).status).toBe(201);
    expect((await createKey("second")).status).toBe(409);
  });

  it("revokes a key, and revoking twice is fine", async () => {
    const created = await createKey();
    const path = `${keysPath()}/${created.apiKey.id}`;
    expect((await request(app).delete(path).set(auth(ownerToken))).status).toBe(204);
    expect((await request(app).delete(path).set(auth(ownerToken))).status).toBe(204);
    const stored = await db.getRepository(ApiKey).findOneByOrFail({ id: created.apiKey.id });
    expect(stored.revokedAt).not.toBeNull();
  });

  it("cannot revoke a key through a different project", async () => {
    const created = await createKey();
    const other = await request(app)
      .post("/v1/projects")
      .set(auth(ownerToken))
      .send({ name: "Other" });
    const otherId = (other.body as { project: { id: string } }).project.id;
    const res = await request(app)
      .delete(`/v1/projects/${otherId}/keys/${created.apiKey.id}`)
      .set(auth(ownerToken));
    expect(res.status).toBe(404);
  });
});

describe("requireApiKey", () => {
  function ingestApp() {
    const small = express();
    small.use(pinoHttp({ logger: silentLogger }));
    small.post("/ingest", requireApiKey(db), (req, res) => {
      res.json(apiKeyOf(req));
    });
    small.use(errorHandler);
    return small;
  }

  it("accepts a valid key and tells which project it belongs to", async () => {
    const created = await createKey();
    const res = await request(ingestApp()).post("/ingest").set("X-Api-Key", created.key);
    expect(res.status).toBe(200);
    expect((res.body as { projectId: string }).projectId).toBe(project.id);
    const stored = await db.getRepository(ApiKey).findOneByOrFail({ id: created.apiKey.id });
    expect(stored.lastUsedAt).not.toBeNull();
  });

  it.each([
    ["missing", undefined],
    ["wrong shape", "hello"],
    ["unknown", generateApiKey().key],
  ])("refuses a %s key", async (_case, key) => {
    const call = request(ingestApp()).post("/ingest");
    const res = key ? await call.set("X-Api-Key", key) : await call;
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe("INVALID_API_KEY");
  });

  it("refuses a revoked key", async () => {
    const created = await createKey();
    await request(app).delete(`${keysPath()}/${created.apiKey.id}`).set(auth(ownerToken));
    const res = await request(ingestApp()).post("/ingest").set("X-Api-Key", created.key);
    expect(res.status).toBe(401);
  });
});
