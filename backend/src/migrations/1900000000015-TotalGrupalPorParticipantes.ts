import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Devuelve al trigger `calcular_total_servicio` la rama grupal.
 *
 * Desde 1810000900000 el trigger recalculaba `total_base` como horas por la
 * tarifa de la responsable en todos los servicios, y pisaba la suma de
 * participantes que escribe `actualizar_total_participantes`: un grupo de 5 h
 * con participantes de 12,500 y 15,000 quedaba con base 15,000. Esa misma
 * redefinicion dejo de calcular `pending_balance`, de modo que el saldo de un
 * grupo nunca bajaba al registrar un pago.
 *
 * Ahora un servicio grupal conserva su `total_base` (lo fijan los
 * participantes) y recalcula el saldo; el individual sigue igual. El descuento
 * del cliente y el snapshot del importe pactado se conservan.
 *
 * La reparacion toca solo grupos abiertos: lo ya finalizado o cancelado es
 * historia financiera y no se reescribe.
 */
export class TotalGrupalPorParticipantes1900000000015 implements MigrationInterface {
  name = 'TotalGrupalPorParticipantes1900000000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
    // Repara los grupos abiertos cuya base quedo pisada: reescribir la base con
    // la suma viva de participantes dispara el trigger y rehace total y saldo.
    await queryRunner.query(`
      UPDATE servicios s
         SET total_base = p.suma
        FROM (
          SELECT service_id, SUM(confirmed_subtotal) AS suma
            FROM service_participants
           WHERE status <> 'cancelada'
           GROUP BY service_id
        ) p
       WHERE p.service_id = s.id
         AND s.service_type = 'grupal'
         AND s.deleted_at IS NULL
         AND s.estado::text IN ('pendiente', 'agendado', 'en_curso')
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
        NEW.total_base := NEW.duracion_pactada_horas * NEW.precio_base_hora_pactado;
        NEW.descuento_cliente := round(
          NEW.total_base * COALESCE(NEW.descuento_cliente_porcentaje, 0) / 100,
          2
        );
        NEW.total_final := NEW.total_base + COALESCE(NEW.total_extras, 0)
          + COALESCE(NEW.total_transporte, 0) - NEW.descuento_cliente;
        RETURN NEW;
      END;
      $$
    `);
  }
}
