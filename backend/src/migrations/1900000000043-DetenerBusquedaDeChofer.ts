import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Marca persistente de "busqueda de chofer detenida" en los viajes.
 *
 * El jefe o el admin pueden parar a mano el reparto de un viaje que se esta
 * ofreciendo o reintentando. La marca vive en la base y no en memoria porque el
 * barrido corre en mas de una replica y debe respetarla; con ella el viaje
 * queda en `notificado` sin chofer pero fuera del reparto hasta que alguien lo
 * reanude, lo pase a Uber o se lo asigne a mano. El nombre de quien lo detuvo
 * se copia: la pantalla lo muestra sin otra consulta y no cambia si luego
 * renombran a la persona.
 *
 * `IF [NOT] EXISTS` en todo: reintentar el despliegue es seguro.
 */
export class DetenerBusquedaDeChofer1900000000043 implements MigrationInterface {
  name = 'DetenerBusquedaDeChofer1900000000043';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE viajes
        ADD COLUMN IF NOT EXISTS reparto_detenido_at timestamptz,
        ADD COLUMN IF NOT EXISTS reparto_detenido_por uuid,
        ADD COLUMN IF NOT EXISTS reparto_detenido_por_nombre varchar(120),
        ADD COLUMN IF NOT EXISTS reparto_detenido_motivo varchar(200)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE viajes
        DROP COLUMN IF EXISTS reparto_detenido_motivo,
        DROP COLUMN IF EXISTS reparto_detenido_por_nombre,
        DROP COLUMN IF EXISTS reparto_detenido_por,
        DROP COLUMN IF EXISTS reparto_detenido_at
    `);
  }
}
