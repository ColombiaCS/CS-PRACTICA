import type { Usuarios } from '../users/entities/user.entity';
import type { LiquidationRecord } from './entities/liquidation-record.entity';

/**
 * Quien ve el dinero de toda la operacion y no solo el de sus empleadas.
 *
 * El auditor lee igual que el admin, pero nunca escribe: las rutas de escritura
 * no lo nombran en `@Roles`, `SoloLecturaDelAuditor` corta por metodo HTTP y,
 * como tercera barrera, las mutaciones del servicio lo rechazan.
 */
export function veTodoElDinero(actor: Pick<Usuarios, 'rol'>): boolean {
  return actor.rol === 'admin' || actor.rol === 'auditor';
}

export function esAuditor(actor: Pick<Usuarios, 'rol'>): boolean {
  return actor.rol === 'auditor';
}

/**
 * Los registros cargan la empleada completa (con su cuenta: email, telefono,
 * ultimo acceso, ubicacion y nombre real), a sus jefes y a quien los registro.
 * Para el auditor solo queda el nombre artistico que la pantalla de cortes
 * pinta: los nombres de pila de los jefes y de quien registro son personal y la
 * pantalla no los usa, asi que se quedan solo como ids.
 */
export function recortarRegistroParaAuditor(
  record: LiquidationRecord,
): LiquidationRecord {
  const persona = (u?: { id: string } | null) => (u ? { id: u.id } : null);
  const { employee, registeredBy, ...resto } = record;
  return {
    ...resto,
    employee: employee
      ? {
          id: employee.id,
          nombreArtistico: employee.nombreArtistico,
          jefe: persona(employee.jefe),
          jefeSecundario: persona(employee.jefeSecundario),
        }
      : null,
    registeredBy: persona(registeredBy),
  } as unknown as LiquidationRecord;
}

/**
 * La ficha de dinero de una empleada para el auditor: los abonos, las
 * obligaciones y las deudas ya no llevan los ids de las cuentas que los
 * registraron, borraron o revirtieron. Cifras, fechas y notas siguen; la
 * pantalla no usa esos ids y no hay motivo para que salgan.
 */
export function recortarFichaParaAuditor<
  T extends {
    cashPayments: object[];
    cashObligations: object[];
    debts: object[];
  },
>(ficha: T): T {
  const sinCuentas = (objeto: object) => {
    const fila = objeto as Record<string, unknown>;
    const {
      registeredByUserId: _a,
      revertedByUserId: _b,
      createdByUserId: _c,
      ...resto
    } = fila;
    return resto;
  };
  return {
    ...ficha,
    cashPayments: ficha.cashPayments.map(sinCuentas),
    cashObligations: ficha.cashObligations.map(sinCuentas),
    debts: ficha.debts.map((deuda) => ({
      ...sinCuentas(deuda),
      payments: Array.isArray((deuda as { payments?: unknown }).payments)
        ? (deuda as { payments: object[] }).payments.map(sinCuentas)
        : undefined,
    })),
  };
}

/** Aplica el recorte a las dos listas de registros de un reporte de corte. */
export function recortarReporteParaAuditor<
  T extends {
    officeRecords: LiquidationRecord[];
    employeeRecords: LiquidationRecord[];
  },
>(report: T): T {
  return {
    ...report,
    officeRecords: report.officeRecords.map(recortarRegistroParaAuditor),
    employeeRecords: report.employeeRecords.map(recortarRegistroParaAuditor),
  };
}
