import type { EntityManager } from 'typeorm';
import { desdeHoraDelNegocio, lunesDeLaSemana } from '../common/locale';

/**
 * Si el momento cae en una semana cuyo corte de la empleada ya esta confirmado.
 *
 * La semana se compara por fecha en hora de Mexico contra el rango del corte
 * (`week_start` a `week_end`), igual que el resto de las consultas de cortes.
 */
export async function semanaCerrada(
  manager: Pick<EntityManager, 'query'>,
  employeeId: string,
  momento: Date,
): Promise<boolean> {
  const filas: unknown[] = await manager.query(
    `SELECT 1 FROM employee_weekly_settlements w
      WHERE w.employee_id = $1
        AND ($2::timestamptz AT TIME ZONE 'America/Mexico_City')::date
            BETWEEN w.week_start AND w.week_end
      LIMIT 1`,
    [employeeId, momento],
  );
  return filas.length > 0;
}

/**
 * Primer instante a partir de `desde` que cae en una semana abierta.
 *
 * Una semana liquidada no se reescribe: lo que haya que corregir despues entra
 * en la primera semana siguiente que siga abierta (su lunes a medianoche, en
 * hora de Mexico). Si `desde` ya esta en una semana abierta, se devuelve tal
 * cual.
 */
export async function primerMomentoAbierto(
  manager: Pick<EntityManager, 'query'>,
  employeeId: string,
  desde: Date,
): Promise<Date> {
  let fecha = new Date(desde);
  // Tope de seguridad: ninguna empleada tiene un ano de cortes confirmados por delante.
  for (
    let i = 0;
    i < 60 && (await semanaCerrada(manager, employeeId, fecha));
    i++
  ) {
    const lunes = new Date(`${lunesDeLaSemana(fecha)}T12:00:00.000Z`);
    lunes.setUTCDate(lunes.getUTCDate() + 7);
    fecha =
      desdeHoraDelNegocio(`${lunes.toISOString().slice(0, 10)}T00:00:00`) ??
      fecha;
  }
  return fecha;
}
