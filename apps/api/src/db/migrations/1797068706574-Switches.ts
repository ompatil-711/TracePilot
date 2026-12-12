import { MigrationInterface, QueryRunner } from "typeorm";

export class Switches1797068706574 implements MigrationInterface {
  name = "Switches1797068706574";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "switches" ("name" character varying(32) NOT NULL, "enabled" boolean NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL, "updated_by" uuid, CONSTRAINT "switches_name_check" CHECK ("name" IN ('demo', 'tester_signup', 'tester_ingest')), CONSTRAINT "PK_7d7b50beb42e946aef0d52a39ce" PRIMARY KEY ("name"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "switches" ADD CONSTRAINT "FK_ac3e743817aee54d821b208ed61" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "switches" DROP CONSTRAINT "FK_ac3e743817aee54d821b208ed61"`,
    );
    await queryRunner.query(`DROP TABLE "switches"`);
  }
}
