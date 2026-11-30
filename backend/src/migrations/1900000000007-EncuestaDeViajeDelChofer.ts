import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Encuesta de fin de viaje del chofer sobre la empleada.
 *
 * Al terminar cada viaje el chofer contesta si la empleada iba bien vestida y
 * si lo trato bien. Es una fila por viaje (`viaje_id` unico), asi que la
 * encuesta no se puede contestar dos veces, y el conteo por chofer sale de aqui
 * (alimenta los retos de choferes). La respuesta tambien se traduce a una
 * calificacion `driver_to_employee`; `rating_id` guarda cual, si se creo.
 */
export class EncuestaDeViajeDelChofer1900000000007 implements MigrationInterface {
  name = 'EncuestaDeViajeDelChofer1900000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS driver_trip_surveys (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        viaje_id uuid NOT NULL UNIQUE REFERENCES viajes(id) ON DELETE CASCADE,
        chofer_id uuid NOT NULL REFERENCES choferes(id) ON DELETE CASCADE,
        empleada_id uuid REFERENCES empleadas(id) ON DELETE SET NULL,
        vestimenta character varying(10) NOT NULL
          CHECK (vestimenta IN ('bien', 'mal')),
        trato character varying(10) NOT NULL
          CHECK (trato IN ('bien', 'mal')),
        comentario text,
        rating_id uuid,
        created_at timestamp with time zone NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_driver_trip_surveys_chofer
        ON driver_trip_surveys (chofer_id, created_at DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_driver_trip_surveys_empleada
        ON driver_trip_surveys (empleada_id, created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS driver_trip_surveys`);
  }
}
