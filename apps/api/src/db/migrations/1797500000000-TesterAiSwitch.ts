import { MigrationInterface, QueryRunner } from "typeorm";

export class TesterAiSwitch1797500000000 implements MigrationInterface {
  name = "TesterAiSwitch1797500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "switches" DROP CONSTRAINT "switches_name_check"`);
    await queryRunner.query(
      `ALTER TABLE "switches" ADD CONSTRAINT "switches_name_check" CHECK ("name" IN ('demo', 'tester_signup', 'tester_ingest', 'tester_ai'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "switches" WHERE "name" = 'tester_ai'`);
    await queryRunner.query(`ALTER TABLE "switches" DROP CONSTRAINT "switches_name_check"`);
    await queryRunner.query(
      `ALTER TABLE "switches" ADD CONSTRAINT "switches_name_check" CHECK ("name" IN ('demo', 'tester_signup', 'tester_ingest'))`,
    );
  }
}
