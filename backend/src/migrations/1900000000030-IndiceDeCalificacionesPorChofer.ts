import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Indice de las calificaciones por chofer.
 *
 * El reparto calcula el score de cada chofer elegible con
 * `AVG(stars) ... WHERE direction = 'employee_to_driver' AND driver_id = ...`
 * dentro de la transaccion que reclama la oferta. La tabla solo tenia indices
 * por empleada y por servicio, asi que cada candidato recorria
 * `interaction_ratings` entera mientras el lock del reclamo tenia retenidos a
 * los demas repartos.
 */
export class IndiceDeCalificacionesPorChofer1900000000030 implements MigrationInterface {
  name = 'IndiceDeCalificacionesPorChofer1900000000030';

  /**
   * Sin transaccion: CREATE INDEX CONCURRENTLY no puede correr dentro de una, y
   * la variante normal bloquea las escrituras de calificaciones mientras
   * construye. Requiere `migrationsTransactionMode: 'each'`.
   */
  transaction = false as const;

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Una construccion concurrente que falla deja el indice invalido, y
    // `IF NOT EXISTS` lo daria por bueno sin rehacerlo. Se limpia primero.
    const filas: Array<{ invalido: boolean }> = await queryRunner.query(
      `SELECT NOT i.indisvalid AS invalido
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_index i ON i.indexrelid = c.oid
        WHERE c.relname = 'idx_interaction_ratings_driver_direction'
          AND n.nspname = 'public'`,
    );
    if (filas[0]?.invalido) {
      await queryRunner.query(
        `DROP INDEX CONCURRENTLY IF EXISTS public."idx_interaction_ratings_driver_direction"`,
      );
    }

    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_interaction_ratings_driver_direction"
         ON public.interaction_ratings ("driver_id", "direction")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX CONCURRENTLY IF EXISTS public."idx_interaction_ratings_driver_direction"`,
    );
  }
}
