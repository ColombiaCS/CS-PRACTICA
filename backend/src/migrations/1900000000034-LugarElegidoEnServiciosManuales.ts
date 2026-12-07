import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lugar registrado elegido de la lista en una solicitud de servicio manual.
 *
 * Antes la ubicacion era solo texto libre. Ahora la empleada puede elegir un
 * lugar activo y no vetado: se guarda la referencia (`preset_location_id`, que
 * pasa a NULL si el lugar se borra) y un snapshot de nombre, direccion y
 * coordenadas, para que el expediente siga diciendo donde fue aunque el lugar
 * cambie o desaparezca. Todo es nullable: una solicitud con texto libre, o
 * anterior a esta migracion, no lleva nada de esto.
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class LugarElegidoEnServiciosManuales1900000000034 implements MigrationInterface {
  name = 'LugarElegidoEnServiciosManuales1900000000034';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "solicitudes_servicio_manual"
         ADD COLUMN IF NOT EXISTS "preset_location_id" uuid,
         ADD COLUMN IF NOT EXISTS "location_name_snapshot" character varying(255),
         ADD COLUMN IF NOT EXISTS "location_address_snapshot" character varying(255),
         ADD COLUMN IF NOT EXISTS "location_lat" numeric(10,7),
         ADD COLUMN IF NOT EXISTS "location_lng" numeric(10,7)`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
           WHERE conname = 'fk_solicitudes_manual_preset_location'
        ) THEN
          ALTER TABLE "solicitudes_servicio_manual"
            ADD CONSTRAINT "fk_solicitudes_manual_preset_location"
            FOREIGN KEY ("preset_location_id")
            REFERENCES "preset_service_locations"("id") ON DELETE SET NULL;
        END IF;
      END
      $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "solicitudes_servicio_manual"
         DROP CONSTRAINT IF EXISTS "fk_solicitudes_manual_preset_location"`,
    );
    await queryRunner.query(
      `ALTER TABLE "solicitudes_servicio_manual"
         DROP COLUMN IF EXISTS "location_lng",
         DROP COLUMN IF EXISTS "location_lat",
         DROP COLUMN IF EXISTS "location_address_snapshot",
         DROP COLUMN IF EXISTS "location_name_snapshot",
         DROP COLUMN IF EXISTS "preset_location_id"`,
    );
  }
}
