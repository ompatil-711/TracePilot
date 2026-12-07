import { MigrationInterface, QueryRunner } from "typeorm";

export class DemoSessions1796570949052 implements MigrationInterface {
  name = "DemoSessions1796570949052";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "demo_sessions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "token_hash" character varying(64) NOT NULL, "ip_hash" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "UQ_49c3d6289dff3e21759d4ad3dcf" UNIQUE ("token_hash"), CONSTRAINT "PK_c01ab53e5154479e902860654c0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "demo_sessions_expires_at_idx" ON "demo_sessions"  ("expires_at") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."demo_sessions_expires_at_idx"`);
    await queryRunner.query(`DROP TABLE "demo_sessions"`);
  }
}
