import { MigrationInterface, QueryRunner } from "typeorm";

export class EventsProjectTimeIndex1796745600000 implements MigrationInterface {
  name = "EventsProjectTimeIndex1796745600000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "events_project_id_occurred_at_idx" ON "events"  ("project_id", "occurred_at") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."events_project_id_occurred_at_idx"`);
  }
}
