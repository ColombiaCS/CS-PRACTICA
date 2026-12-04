import { DataSource } from 'typeorm';
import {
  consultaDeVerificacion,
  VERIFICACIONES,
} from '../src/liquidations/conciliacion.verificaciones';

/**
 * Las consultas de la conciliacion contra el esquema migrado, con los parametros
 * de verdad.
 *
 * Una columna que no existe, un tipo mal inferido (`$1 - interval` sin `::timestamptz`
 * hacia que Postgres tomara el parametro por un intervalo) o un parametro que sobra
 * rompen la conciliacion entera con un 500, y los tests unitarios no lo ven porque
 * no tocan Postgres. En una base recien migrada y vacia ninguna debe devolver filas.
 */
describe('conciliacion de dinero: las consultas son validas contra el esquema real', () => {
  let base: DataSource;

  beforeAll(async () => {
    base = new DataSource({
      type: 'postgres',
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT),
      username: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_NAME,
    });
    await base.initialize();
  });

  afterAll(async () => {
    await base.destroy();
  });

  const desde = new Date('2026-11-23T06:00:00.000Z');
  const hasta = new Date('2026-11-30T06:00:00.000Z');

  it.each(VERIFICACIONES.map((v) => [v.id, v.sql] as const))(
    '%s',
    async (_id, sql) => {
      const filas: unknown[] = await base.query(
        consultaDeVerificacion(sql),
        sql.includes('$1') ? [desde, hasta] : [],
      );

      expect(filas).toEqual([]);
    },
  );

  describe('corte-semanal-empleada con abono a deuda', () => {
    const ids = {
      usuario: '00000000-0000-4000-8000-0000000000c1',
      empleadaUsuario: '22222222-2222-4222-8222-2222222222c1',
      empleada: '33333333-3333-4333-8333-3333333333c1',
    };
    const sql = VERIFICACIONES.find(
      (v) => v.id === 'corte-semanal-empleada',
    )!.sql;

    async function limpiar() {
      await base.query(
        'DELETE FROM employee_weekly_settlements WHERE employee_id = $1',
        [ids.empleada],
      );
      await base.query('DELETE FROM empleadas WHERE id = $1', [ids.empleada]);
      await base.query('DELETE FROM usuarios WHERE id = ANY($1)', [
        [ids.usuario, ids.empleadaUsuario],
      ]);
    }

    async function sembrarCorte(neto: number) {
      await base.query(
        `INSERT INTO usuarios (id, email, password_hash, rol, nombre, activo)
         VALUES ($1, 'concil-admin@example.com', 'hash', 'admin', 'Admin', true),
                ($2, 'concil-emp@example.com', 'hash', 'empleada', 'Emp', true)`,
        [ids.usuario, ids.empleadaUsuario],
      );
      await base.query(
        `INSERT INTO empleadas
          (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
           precio_base_hora, disponible, catalogo_activo)
         VALUES ($1, $2, 'Emp Real', 'Emp Art', 'concil-emp', 200, true, true)`,
        [ids.empleada, ids.empleadaUsuario],
      );
      // Bruto 22190, sin efectivo compensado, 400 destinados a la deuda.
      await base.query(
        `INSERT INTO employee_weekly_settlements
          (employee_id, week_start, week_end, gross_employee_pay, cash_offset,
           net_employee_pay, remaining_cash_debt, debt_offset, confirmed_by_user_id)
         VALUES ($1, '2026-11-23', '2026-11-29', 22190, 0, $2, 0, 400, $3)`,
        [ids.empleada, neto, ids.usuario],
      );
    }

    beforeEach(limpiar);
    afterEach(limpiar);

    it('un corte liquidado con abono a deuda no es una discrepancia', async () => {
      await sembrarCorte(21790);

      const filas: unknown[] = await base.query(consultaDeVerificacion(sql), [
        desde,
        hasta,
      ]);

      expect(filas).toEqual([]);
    });

    it('un neto que no descuenta el abono a deuda si se marca', async () => {
      await sembrarCorte(22190);

      const filas = await base.query<Array<{ esperado: string }>>(
        consultaDeVerificacion(sql),
        [desde, hasta],
      );

      expect(filas).toHaveLength(1);
      expect(Number(filas[0].esperado)).toBe(21790);
    });
  });

  it('hay al menos una verificacion y ninguna repite su identificador', () => {
    const ids = VERIFICACIONES.map((v) => v.id);

    expect(ids.length).toBeGreaterThan(20);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
