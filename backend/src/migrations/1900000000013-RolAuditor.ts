import { MigrationInterface, QueryRunner } from 'typeorm';

export class RolAuditor1900000000013 implements MigrationInterface {
  name = 'RolAuditor1900000000013';

  // ADD VALUE no se puede usar dentro de la misma transaccion que lo crea; con
  // el modo `each` esta migracion corre en la suya y el valor nuevo no se usa
  // hasta que termina.
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."usuarios_rol_enum" ADD VALUE IF NOT EXISTS 'auditor'`,
    );
  }

  // El valor 'auditor' del enum no se quita: Postgres no permite borrar un
  // valor de un enum y dejarlo no estorba.
  public async down(): Promise<void> {
    // Intencionalmente vacio.
  }
}
