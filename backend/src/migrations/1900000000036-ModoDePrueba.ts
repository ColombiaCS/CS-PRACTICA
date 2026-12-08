import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Modo de prueba para recorrer el cobro por transferencia en produccion: una
 * modelo que no sale en el catalogo y cuentas que solo se muestran en su chat.
 */
export class ModoDePrueba1900000000036 implements MigrationInterface {
  name = 'ModoDePrueba1900000000036';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE empleadas ADD COLUMN IF NOT EXISTS es_prueba boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE authorized_bank_accounts ADD COLUMN IF NOT EXISTS solo_pruebas boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE authorized_bank_accounts DROP COLUMN IF EXISTS solo_pruebas`,
    );
    await queryRunner.query(
      `ALTER TABLE empleadas DROP COLUMN IF EXISTS es_prueba`,
    );
  }
}
