import type { MoneyOverviewRow } from "@/components/erp/dinero/types";

/**
 * Totales del listado de dinero, para las tarjetas, el pie y los equipos.
 *
 * Solo agregan cifras que el servidor ya calculo por persona; se suman en
 * centavos enteros para que el pie no arrastre el error de coma flotante de
 * mil sumas de decimales. Ninguna cifra nueva nace aqui.
 */
export function sumaDe<T>(filas: T[], valor: (fila: T) => number): number {
  return (
    filas.reduce((suma, fila) => suma + Math.round(valor(fila) * 100), 0) / 100
  );
}

export interface TotalesDelListado {
  personas: number;
  servicios: number;
  generado: number;
  /** Comision de la casa sobre lo generado. */
  comision: number;
  ganancia: number;
  compensado: number;
  /** Lo destinado de su paga a liquidar deuda al cerrar la semana. */
  abonoDeuda: number;
  sePaga: number;
  efectivo: number;
  deuda: number;
  saldo: number;
  provisional: number;
  /** Lo que se debe pagar: saldos a favor de ella. */
  porPagar: number;
  /** Lo que se debe cobrar: saldos a favor de la casa. */
  porCobrar: number;
  personasPorPagar: number;
  personasPorCobrar: number;
  liquidadas: number;
}

export function totalesDelListado(filas: MoneyOverviewRow[]): TotalesDelListado {
  return {
    personas: filas.length,
    servicios: filas.reduce((suma, f) => suma + f.servicesCount, 0),
    generado: sumaDe(filas, (f) => f.totalCollected),
    comision: sumaDe(filas, (f) => f.companyCommission),
    ganancia: sumaDe(filas, (f) => f.employeeGrossPay),
    compensado: sumaDe(filas, (f) => f.cashOffset),
    abonoDeuda: sumaDe(filas, (f) => f.debtOffset),
    sePaga: sumaDe(filas, (f) => f.netEmployeePay),
    efectivo: sumaDe(filas, (f) => f.remainingCashDebt),
    deuda: sumaDe(filas, (f) => f.debtOutstanding),
    saldo: sumaDe(filas, (f) => f.balance),
    provisional: sumaDe(filas, (f) => f.cashProvisional),
    porPagar: sumaDe(filas, (f) => Math.max(0, f.balance)),
    porCobrar: sumaDe(filas, (f) => Math.max(0, -f.balance)),
    personasPorPagar: filas.filter((f) => f.balance > 0).length,
    personasPorCobrar: filas.filter((f) => f.balance < 0).length,
    liquidadas: filas.filter((f) => f.settlementStatus === "confirmed").length,
  };
}

/** Identificador del grupo de quien no tiene jefe asignado. */
export const SIN_JEFE = "sin-jefe";

export interface EquipoDeDinero {
  jefeId: string;
  /** `null` cuando no se puede mostrar el nombre (perfil de auditor). */
  nombre: string | null;
  filas: MoneyOverviewRow[];
  totales: TotalesDelListado;
}

/**
 * Agrupa las filas por jefe. Una persona con dos jefes cuenta en los dos
 * equipos, asi que la suma de los equipos puede superar el total del listado;
 * la pantalla lo avisa. Sin jefe va en su propio grupo, al final.
 */
export function equiposDe(filas: MoneyOverviewRow[]): EquipoDeDinero[] {
  const grupos = new Map<string, EquipoDeDinero>();
  for (const fila of filas) {
    const jefes = fila.jefes.length
      ? fila.jefes
      : [{ id: SIN_JEFE, nombre: "Sin jefe asignado" }];
    for (const jefe of jefes) {
      const grupo = grupos.get(jefe.id) ?? {
        jefeId: jefe.id,
        nombre: jefe.nombre,
        filas: [],
        totales: totalesDelListado([]),
      };
      grupo.filas.push(fila);
      grupos.set(jefe.id, grupo);
    }
  }
  return [...grupos.values()]
    .map((grupo) => ({ ...grupo, totales: totalesDelListado(grupo.filas) }))
    .sort((a, b) => {
      if (a.jefeId === SIN_JEFE) return 1;
      if (b.jefeId === SIN_JEFE) return -1;
      return a.jefeId.localeCompare(b.jefeId);
    });
}

/** Como se llama un equipo: el nombre del jefe o, sin el, "Equipo N". */
export function nombreDeEquipo(equipo: EquipoDeDinero, indice: number): string {
  return equipo.nombre ?? `Equipo ${indice + 1}`;
}
