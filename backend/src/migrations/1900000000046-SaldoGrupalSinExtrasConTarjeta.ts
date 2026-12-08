import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Saldo del servicio grupal: los extras que no son transferencia ya se cobraron
 * y el pago de mas deja de esconderse.
 *
 * Un extra cobrado con tarjeta en la terminal entraba en `total_extras` y, por
 * tanto, en `pending_balance`: el grupo por transferencia no se podia cerrar y
 * el chat le pedia al cliente un comprobante por dinero que ya habia pagado.
 * Ahora la rama grupal descuenta del saldo los extras con `metodo_pago` distinto
 * de transferencia. `GREATEST(..., 0)` ocultaba, ademas, lo pagado de mas
 * (retirar a una participante con el grupo ya pagado, bajar horas, un pago
 * mayor que el saldo): `saldo_a_favor` lo deja a la vista.
 *
 * La rama individual no cambia: `pending_balance` sigue en 0 y el saldo a favor
 * tambien. Es la definicion de `1900000000015` con dos asignaciones nuevas en
 * la rama grupal.
 *
 * Reparacion de datos (no reversible en `down`, que solo devuelve la funcion):
 * - los grupos abiertos rehacen su saldo con la regla nueva;
 * - las modelos de un grupo pendiente que no paga por transferencia pierden el
 *   plazo de 30 min que no les correspondia, y la solicitud confirmada tambien.
 *   Sin esto esos grupos se ven libres para otro jefe y no podian iniciar.
 */
export class SaldoGrupalSinExtrasConTarjeta1900000000046 implements MigrationInterface {
  name = 'SaldoGrupalSinExtrasConTarjeta1900000000046';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "servicios"
        ADD COLUMN IF NOT EXISTS "saldo_a_favor" numeric(12,2) NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.calcular_total_servicio() RETURNS trigger
          LANGUAGE plpgsql
          AS $$
      DECLARE
        v_cobrado_fuera numeric := 0;
      BEGIN
        NEW.service_base_amount_snapshot := COALESCE(
          NEW.service_base_amount_snapshot,
          NEW.duracion_pactada_horas * NEW.precio_base_hora_pactado
        );
        IF NEW.service_type IS DISTINCT FROM 'grupal' THEN
          NEW.total_base := NEW.duracion_pactada_horas * NEW.precio_base_hora_pactado;
        END IF;
        NEW.descuento_cliente := round(
          COALESCE(NEW.total_base, 0) * COALESCE(NEW.descuento_cliente_porcentaje, 0) / 100,
          2
        );
        NEW.total_final := COALESCE(NEW.total_base, 0) + COALESCE(NEW.total_extras, 0)
          + COALESCE(NEW.total_transporte, 0) - NEW.descuento_cliente;
        IF NEW.service_type = 'grupal' THEN
          -- Lo cobrado en terminal o en efectivo no se transfiere: sale del saldo.
          SELECT COALESCE(SUM(precio_cobrado), 0)
            INTO v_cobrado_fuera
            FROM extras_servicio
           WHERE servicio_id = NEW.id
             AND metodo_pago::text <> 'transferencia';
          NEW.pending_balance := GREATEST(
            NEW.total_final - COALESCE(NEW.total_paid, 0) - v_cobrado_fuera, 0
          );
          NEW.saldo_a_favor := GREATEST(
            COALESCE(NEW.total_paid, 0) - (NEW.total_final - v_cobrado_fuera), 0
          );
        ELSE
          NEW.pending_balance := 0;
          NEW.saldo_a_favor := 0;
        END IF;
        RETURN NEW;
      END;
      $$
    `);

    await queryRunner.query(`
      UPDATE servicios
         SET total_extras = total_extras
       WHERE service_type = 'grupal'
         AND deleted_at IS NULL
         AND estado::text IN ('pendiente', 'en_curso')
    `);
    await queryRunner.query(`
      UPDATE service_participants p
         SET hold_expires_at = NULL
        FROM servicios s
       WHERE s.id = p.service_id
         AND s.service_type = 'grupal'
         AND s.estado::text = 'pendiente'
         AND s.metodo_pago::text <> 'transferencia'
         AND p.status = 'reservada'
         AND p.hold_expires_at IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE group_service_requests
         SET hold_expires_at = NULL
       WHERE status = 'confirmada'
         AND hold_expires_at IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.calcular_total_servicio() RETURNS trigger
          LANGUAGE plpgsql
          AS $$
      BEGIN
        NEW.service_base_amount_snapshot := COALESCE(
          NEW.service_base_amount_snapshot,
          NEW.duracion_pactada_horas * NEW.precio_base_hora_pactado
        );
        IF NEW.service_type IS DISTINCT FROM 'grupal' THEN
          NEW.total_base := NEW.duracion_pactada_horas * NEW.precio_base_hora_pactado;
        END IF;
        NEW.descuento_cliente := round(
          COALESCE(NEW.total_base, 0) * COALESCE(NEW.descuento_cliente_porcentaje, 0) / 100,
          2
        );
        NEW.total_final := COALESCE(NEW.total_base, 0) + COALESCE(NEW.total_extras, 0)
          + COALESCE(NEW.total_transporte, 0) - NEW.descuento_cliente;
        IF NEW.service_type = 'grupal' THEN
          NEW.pending_balance := GREATEST(NEW.total_final - COALESCE(NEW.total_paid, 0), 0);
        ELSE
          NEW.pending_balance := 0;
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(
      `ALTER TABLE "servicios" DROP COLUMN IF EXISTS "saldo_a_favor"`,
    );
  }
}
