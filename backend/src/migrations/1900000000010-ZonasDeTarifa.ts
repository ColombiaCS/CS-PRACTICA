import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tarifa de traslado por zona.
 *
 * Hasta ahora toda ubicacion externa pagaba el mismo cargo fijo
 * (`transport_settings.external_location_fee`). Con `zonas_tarifa` el sistema
 * asigna el precio a partir de las coordenadas del pin: cada zona es un punto
 * con un radio y un precio, y gana la zona cuyo centro queda mas cerca entre las
 * que contienen el punto. Sin zona, o con la tabla vacia, se sigue cobrando el
 * cargo fijo, asi que no cambia nada hasta que se cargue la lista.
 *
 * El chofer cobra la mitad del cargo al cliente (regla vigente), asi que no hace
 * falta un segundo precio.
 */
export class ZonasDeTarifa1900000000010 implements MigrationInterface {
  name = 'ZonasDeTarifa1900000000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS zonas_tarifa (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        nombre character varying(80) NOT NULL,
        centro_lat numeric(10,7) NOT NULL,
        centro_lng numeric(10,7) NOT NULL,
        radio_m integer NOT NULL CHECK (radio_m > 0),
        precio numeric(10,2) NOT NULL CHECK (precio >= 0),
        prioridad integer NOT NULL DEFAULT 0,
        activa boolean NOT NULL DEFAULT true,
        created_at timestamp with time zone NOT NULL DEFAULT now(),
        updated_at timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_zonas_tarifa_nombre
        ON zonas_tarifa (lower(nombre))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS zonas_tarifa`);
  }
}
