import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cargo de transporte y veto por lugar predefinido (moteles y hoteles).
 *
 * `transport_charge` es lo que se le cobra al cliente por ir a ese lugar (el
 * "Uber" de la lista de la operacion); 0 es sin cargo, que es lo que valian
 * hasta ahora todos los lugares, asi que el default no cambia ningun servicio
 * existente. El pago del chofer no depende de esta columna.
 *
 * `vetoed` saca el lugar de toda reserva aunque siga `active`: el motivo y la
 * fecha quedan en la propia fila para poder explicar despues por que no se
 * manda a nadie alli. Todo con `IF [NOT] EXISTS`: reintentar es seguro.
 */
export class VetoYCargoEnLugares1900000000032 implements MigrationInterface {
  name = 'VetoYCargoEnLugares1900000000032';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         ADD COLUMN IF NOT EXISTS "transport_charge" numeric(12,2) NOT NULL DEFAULT 0,
         ADD COLUMN IF NOT EXISTS "vetoed" boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS "vetoed_reason" character varying(240),
         ADD COLUMN IF NOT EXISTS "vetoed_at" timestamp with time zone`,
    );
    // Lo que se lee en cada reserva es "activo y no vetado"; el indice anterior
    // (active, sort_order) no distingue vetados y esta lista es corta, asi que
    // el parcial es solo para los vetados, que son los que el panel filtra.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_preset_service_locations_vetoed"
         ON "preset_service_locations" ("vetoed") WHERE "vetoed" = true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_preset_service_locations_vetoed"`,
    );
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         DROP COLUMN IF EXISTS "vetoed_at",
         DROP COLUMN IF EXISTS "vetoed_reason",
         DROP COLUMN IF EXISTS "vetoed",
         DROP COLUMN IF EXISTS "transport_charge"`,
    );
  }
}
