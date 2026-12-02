import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Reabre las deudas que quedaron `paid` sin que sus abonos vivos las cubran.
 *
 * Al confirmar un corte, guardar la deuda con su relacion `payments` cargada
 * borraba los abonos recien insertados (TypeORM los tomaba por huerfanos): la
 * deuda quedaba saldada sin ningun abono. Deshacer el corte ya no tenia nada
 * que revertir y la deuda seguia en `paid`, oculta de las pantallas de dinero.
 * El codigo ya no lo hace; esto repara las filas que dejo.
 *
 * Una deuda solo pasa a `paid` por abonos, asi que `paid` con abonos vivos por
 * debajo del importe es siempre una fila danada. No se toca nada mas.
 */
export class ReabrirDeudasSaldadasSinAbonos1900000000014 implements MigrationInterface {
  name = 'ReabrirDeudasSaldadasSinAbonos1900000000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE liquidation_debts d
         SET status = 'pending', updated_at = now()
       WHERE d.status = 'paid'
         AND d.deleted_at IS NULL
         AND d.amount > COALESCE((
           SELECT sum(p.amount) FROM liquidation_payments p
            WHERE p.debt_id = d.id AND p.deleted_at IS NULL), 0)
    `);
  }

  public async down(): Promise<void> {
    // Sin marcha atras: no se puede saber que filas estaban danadas antes.
  }
}
