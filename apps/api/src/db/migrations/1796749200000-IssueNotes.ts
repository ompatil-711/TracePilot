import { MigrationInterface, QueryRunner } from "typeorm";

export class IssueNotes1796749200000 implements MigrationInterface {
  name = "IssueNotes1796749200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "issue_notes" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "project_id" uuid NOT NULL, "issue_id" uuid NOT NULL, "user_id" uuid, "author" character varying(16) NOT NULL, "kind" character varying(16) NOT NULL, "body" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "issue_notes_body_check" CHECK (char_length("body") BETWEEN 1 AND 2000), CONSTRAINT "issue_notes_author_check" CHECK ("author" IN ('member', 'demo')), CONSTRAINT "issue_notes_kind_check" CHECK ("kind" IN ('comment', 'resolution')), CONSTRAINT "PK_26bf82c3dea30451ca09c2c7f62" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "issue_notes_issue_id_created_at_idx" ON "issue_notes"  ("issue_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "issue_notes" ADD CONSTRAINT "FK_968283c9efc97bd6cfacb7258d8" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "issue_notes" ADD CONSTRAINT "FK_c87ba3e9916c5f47928da7f088b" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "issue_notes" ADD CONSTRAINT "FK_c0dd0814e7d40517dd6c9dcb827" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "issue_notes" DROP CONSTRAINT "FK_c0dd0814e7d40517dd6c9dcb827"`,
    );
    await queryRunner.query(
      `ALTER TABLE "issue_notes" DROP CONSTRAINT "FK_c87ba3e9916c5f47928da7f088b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "issue_notes" DROP CONSTRAINT "FK_968283c9efc97bd6cfacb7258d8"`,
    );
    await queryRunner.query(`DROP INDEX "public"."issue_notes_issue_id_created_at_idx"`);
    await queryRunner.query(`DROP TABLE "issue_notes"`);
  }
}
