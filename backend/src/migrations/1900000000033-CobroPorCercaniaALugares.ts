import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cobro de transporte por cercania a un lugar registrado.
 *
 * Un cliente que comparte un pin normal a unos metros de un motel de la lista
 * paga lo mismo que pagaria yendo a ese motel. `radius_m` es lo cerca que hay
 * que estar: 200 m de partida, y 0 apaga el cobro por cercania de ese lugar.
 *
 * La seleccion vive en `lugares_cercanos` (Heavy DB): devuelve el lugar activo
 * y no vetado mas cercano en cuyo radio cae el punto y, aparte, el vetado mas
 * cercano en su radio. Quien decide cual manda es el backend, que es quien
 * sabe que un vetado mas cerca que el activo pide la aprobacion de un jefe.
 *
 * Las columnas nuevas de `servicios` son snapshots (sin llave foranea): el
 * lugar puede borrarse o renombrarse y el expediente tiene que seguir
 * diciendo "cobrado como Motel X (a N m)". Todo es nullable: un servicio sin
 * cercania, o anterior a esta migracion, simplemente no las lleva.
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class CobroPorCercaniaALugares1900000000033 implements MigrationInterface {
  name = 'CobroPorCercaniaALugares1900000000033';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         ADD COLUMN IF NOT EXISTS "radius_m" integer NOT NULL DEFAULT 200`,
    );
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         DROP CONSTRAINT IF EXISTS "chk_preset_service_locations_radius_m"`,
    );
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         ADD CONSTRAINT "chk_preset_service_locations_radius_m"
         CHECK ("radius_m" BETWEEN 0 AND 2000)`,
    );

    await queryRunner.query(
      `ALTER TABLE "servicios"
         ADD COLUMN IF NOT EXISTS "cobrado_como_lugar_id" uuid,
         ADD COLUMN IF NOT EXISTS "cobrado_como_lugar_nombre" character varying(80),
         ADD COLUMN IF NOT EXISTS "cobrado_como_distancia_m" integer,
         ADD COLUMN IF NOT EXISTS "cerca_de_vetado_id" uuid,
         ADD COLUMN IF NOT EXISTS "cerca_de_vetado_nombre" character varying(80),
         ADD COLUMN IF NOT EXISTS "cerca_de_vetado_distancia_m" integer,
         ADD COLUMN IF NOT EXISTS "cerca_de_vetado_aprobado_at" timestamp with time zone,
         ADD COLUMN IF NOT EXISTS "cerca_de_vetado_aprobado_por" uuid`,
    );
    // La bandeja del jefe filtra los pendientes con la advertencia sin resolver.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_servicios_cerca_de_vetado_sin_aprobar"
         ON "servicios" ("cerca_de_vetado_id")
         WHERE "cerca_de_vetado_id" IS NOT NULL
           AND "cerca_de_vetado_aprobado_at" IS NULL`,
    );

    await queryRunner.query(
      `CREATE OR REPLACE FUNCTION lugares_cercanos(
         p_lat double precision,
         p_lng double precision
       )
       RETURNS TABLE (
         id uuid,
         name character varying,
         distancia_m integer,
         transport_charge numeric,
         vetado boolean
       ) AS $$
         WITH medidos AS (
           SELECT l.id, l.name, l.transport_charge, l.vetoed, l.active, l.radius_m,
                  calcular_distancia_haversine(
                    p_lat, p_lng,
                    l.latitude::double precision, l.longitude::double precision
                  ) * 1000 AS metros
             FROM preset_service_locations l
            WHERE l.radius_m > 0
         ),
         en_rango AS (
           SELECT * FROM medidos WHERE metros <= radius_m
         ),
         activo AS (
           SELECT * FROM en_rango
            WHERE active AND NOT vetoed
            ORDER BY metros, id LIMIT 1
         ),
         vetado AS (
           SELECT * FROM en_rango
            WHERE vetoed
            ORDER BY metros, id LIMIT 1
         )
         SELECT a.id, a.name, round(a.metros)::integer, a.transport_charge, false
           FROM activo a
         UNION ALL
         SELECT v.id, v.name, round(v.metros)::integer, v.transport_charge, true
           FROM vetado v
       $$ LANGUAGE sql STABLE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS lugares_cercanos(double precision, double precision)`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_servicios_cerca_de_vetado_sin_aprobar"`,
    );
    await queryRunner.query(
      `ALTER TABLE "servicios"
         DROP COLUMN IF EXISTS "cerca_de_vetado_aprobado_por",
         DROP COLUMN IF EXISTS "cerca_de_vetado_aprobado_at",
         DROP COLUMN IF EXISTS "cerca_de_vetado_distancia_m",
         DROP COLUMN IF EXISTS "cerca_de_vetado_nombre",
         DROP COLUMN IF EXISTS "cerca_de_vetado_id",
         DROP COLUMN IF EXISTS "cobrado_como_distancia_m",
         DROP COLUMN IF EXISTS "cobrado_como_lugar_nombre",
         DROP COLUMN IF EXISTS "cobrado_como_lugar_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         DROP CONSTRAINT IF EXISTS "chk_preset_service_locations_radius_m"`,
    );
    await queryRunner.query(
      `ALTER TABLE "preset_service_locations"
         DROP COLUMN IF EXISTS "radius_m"`,
    );
  }
}
