import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Reembolsos pendientes de un servicio.
 *
 * Cancelar un grupo con dinero cobrado, o reducirlo cuando ya estaba pagado,
 * dejaba ese dinero sin rastro: el servicio moria con `total_paid` y nadie
 * sabia que habia que devolverlo. Cada devolucion se asienta aqui como
 * `pendiente` y el administrador la resuelve como `pagado` o `descartado`.
 *
 * `ON DELETE RESTRICT` en el servicio: un reembolso es dinero del cliente y no
 * debe desaparecer porque se borre el servicio. Los usuarios, en cambio,
 * quedan en `SET NULL` para no impedir su baja.
 */
export class ReembolsosDeServicio1900000000040 implements MigrationInterface {
  name = 'ReembolsosDeServicio1900000000040';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reembolsos_de_servicio" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "service_id" uuid NOT NULL REFERENCES "servicios"("id") ON DELETE RESTRICT,
        "monto" numeric(12,2) NOT NULL CHECK ("monto" > 0),
        "estado" varchar(20) NOT NULL DEFAULT 'pendiente'
          CHECK ("estado" IN ('pendiente', 'pagado', 'descartado')),
        "motivo" varchar(300) NOT NULL,
        "creado_por" uuid REFERENCES "usuarios"("id") ON DELETE SET NULL,
        "resuelto_por" uuid REFERENCES "usuarios"("id") ON DELETE SET NULL,
        "resuelto_at" timestamptz,
        "nota_resolucion" varchar(300),
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_reembolsos_servicio_pendientes"
        ON "reembolsos_de_servicio" ("created_at" DESC)
        WHERE "estado" = 'pendiente'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_reembolsos_servicio_service"
        ON "reembolsos_de_servicio" ("service_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_reembolsos_servicio_service"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_reembolsos_servicio_pendientes"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "reembolsos_de_servicio"`);
  }
}
