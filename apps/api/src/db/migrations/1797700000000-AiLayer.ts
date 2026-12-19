import { MigrationInterface, QueryRunner } from "typeorm";

export class AiLayer1797700000000 implements MigrationInterface {
  name = "AiLayer1797700000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "vector"`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "embedding" vector(768)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "embedding_model" character varying(100)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "embedding_hash" character(64)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "embedded_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "issues" ADD CONSTRAINT "issues_embedding_model_check" CHECK (("embedding" IS NULL) = ("embedding_model" IS NULL))`,
    );
    await queryRunner.query(
      `CREATE INDEX "issues_embedding_hnsw_idx" ON "issues" USING hnsw ("embedding" vector_cosine_ops)`,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_explanations" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "project_id" uuid NOT NULL, "issue_id" uuid NOT NULL, "model" character varying(100) NOT NULL, "prompt_version" character varying(32) NOT NULL, "input_hash" character(64) NOT NULL, "response" jsonb NOT NULL, "evidence_issue_ids" uuid array NOT NULL DEFAULT '{}', "pregenerated" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "ai_explanations_pkey" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "ai_explanations_issue_id_created_at_idx" ON "ai_explanations" ("issue_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "ai_explanations_issue_id_input_hash_key" ON "ai_explanations" ("issue_id", "input_hash") `,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_explanations" ADD CONSTRAINT "ai_explanations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_explanations" ADD CONSTRAINT "ai_explanations_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "ai_explanations"`);
    await queryRunner.query(`DROP INDEX "issues_embedding_hnsw_idx"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP CONSTRAINT "issues_embedding_model_check"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "embedded_at"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "embedding_hash"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "embedding_model"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "embedding"`);
  }
}
