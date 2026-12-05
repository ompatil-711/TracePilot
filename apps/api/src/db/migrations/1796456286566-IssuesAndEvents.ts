import { MigrationInterface, QueryRunner } from "typeorm";

export class IssuesAndEvents1796456286566 implements MigrationInterface {
  name = "IssuesAndEvents1796456286566";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "issues" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "project_id" uuid NOT NULL, "fingerprint" character(64) NOT NULL, "title" character varying(200) NOT NULL, "type" character varying(200) NOT NULL, "culprit" character varying(300), "level" character varying(16) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'open', "first_seen" TIMESTAMP WITH TIME ZONE NOT NULL, "last_seen" TIMESTAMP WITH TIME ZONE NOT NULL, "event_count" integer NOT NULL DEFAULT '0', "resolved_at" TIMESTAMP WITH TIME ZONE, "reopened_count" integer NOT NULL DEFAULT '0', "resolution_note" text, CONSTRAINT "issues_project_id_fingerprint_key" UNIQUE ("project_id", "fingerprint"), CONSTRAINT "issues_event_count_check" CHECK ("event_count" >= 0), CONSTRAINT "issues_level_check" CHECK ("level" IN ('error', 'warning', 'info')), CONSTRAINT "issues_status_check" CHECK ("status" IN ('open', 'resolved', 'ignored')), CONSTRAINT "PK_9d8ecbbeff46229c700f0449257" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "issues_project_id_status_last_seen_idx" ON "issues"  ("project_id", "status", "last_seen") `,
    );
    await queryRunner.query(
      `CREATE TABLE "events" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "project_id" uuid NOT NULL, "issue_id" uuid NOT NULL, "event_id" uuid NOT NULL, "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL, "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "level" character varying(16) NOT NULL, "message" text NOT NULL, "stack" jsonb, "context" jsonb, "tags" jsonb, "service" character varying(100), "environment" character varying(100), "release" character varying(100), "pruned" boolean NOT NULL DEFAULT false, CONSTRAINT "events_project_id_event_id_key" UNIQUE ("project_id", "event_id"), CONSTRAINT "PK_40731c7151fe4be3116e45ddf73" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "events_issue_id_occurred_at_idx" ON "events"  ("issue_id", "occurred_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "issues" ADD CONSTRAINT "FK_11f35e8296e10c229e7b68c68d4" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "events" ADD CONSTRAINT "FK_eb39d823959d74ba918a17636b3" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "events" ADD CONSTRAINT "FK_f8444e7ccf572ed41f658ec72ff" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "events" DROP CONSTRAINT "FK_f8444e7ccf572ed41f658ec72ff"`,
    );
    await queryRunner.query(
      `ALTER TABLE "events" DROP CONSTRAINT "FK_eb39d823959d74ba918a17636b3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "issues" DROP CONSTRAINT "FK_11f35e8296e10c229e7b68c68d4"`,
    );
    await queryRunner.query(`DROP INDEX "public"."events_issue_id_occurred_at_idx"`);
    await queryRunner.query(`DROP TABLE "events"`);
    await queryRunner.query(`DROP INDEX "public"."issues_project_id_status_last_seen_idx"`);
    await queryRunner.query(`DROP TABLE "issues"`);
  }
}
