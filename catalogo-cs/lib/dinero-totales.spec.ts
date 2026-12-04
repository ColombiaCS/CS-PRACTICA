import type { MoneyOverviewRow } from "@/components/erp/dinero/types";
import {
  SIN_JEFE,
  equiposDe,
  nombreDeEquipo,
  sumaDe,
  totalesDelListado,
} from "./dinero-totales";

const fila = (parcial: Partial<MoneyOverviewRow>): MoneyOverviewRow => ({
  employeeId: "e1",
  employeeName: "Ana",
  realName: null,
  active: true,
  jefes: [],
  servicesCount: 1,
  salesTotal: 0,
  totalCollected: 0,
  companyCommission: 0,
  finesTotal: 0,
  employeeGrossPay: 0,
  cashOffset: 0,
  debtOffset: 0,
  netEmployeePay: 0,
  cashOutstanding: 0,
  debtOutstanding: 0,
  remainingCashDebt: 0,
  cashProvisional: 0,
  balance: 0,
  settlementStatus: "preview",
  confirmedAt: null,
  salesDeltaPct: null,
  ...parcial,
});

describe("sumaDe", () => {
  it("suma en centavos y no arrastra error de coma flotante", () => {
    const filas = Array.from({ length: 10 }, () => ({ importe: 0.1 }));
    expect(sumaDe(filas, (f) => f.importe)).toBe(1);
  });
});

describe("totalesDelListado", () => {
  it("separa lo que se paga de lo que se cobra y cuenta las personas de cada lado", () => {
    const totales = totalesDelListado([
      fila({ employeeId: "a", balance: 600, settlementStatus: "confirmed" }),
      fila({ employeeId: "b", balance: -400 }),
      fila({ employeeId: "c", balance: 0 }),
    ]);
    expect(totales.porPagar).toBe(600);
    expect(totales.porCobrar).toBe(400);
    expect(totales.personasPorPagar).toBe(1);
    expect(totales.personasPorCobrar).toBe(1);
    expect(totales.liquidadas).toBe(1);
    expect(totales.saldo).toBe(200);
  });

  it("se le paga menos efectivo menos deuda da el saldo, tambien en el total", () => {
    const filas = [
      fila({ employeeId: "a", netEmployeePay: 700, remainingCashDebt: 100, debtOutstanding: 200, balance: 400 }),
      fila({ employeeId: "b", netEmployeePay: 0, remainingCashDebt: 300, debtOutstanding: 0, balance: -300 }),
    ];
    const t = totalesDelListado(filas);
    expect(t.sePaga - t.efectivo - t.deuda).toBe(t.saldo);
  });
});

describe("equiposDe", () => {
  it("una persona con dos jefes cuenta en los dos equipos", () => {
    const equipos = equiposDe([
      fila({ employeeId: "a", jefes: [{ id: "j1", nombre: "Andres" }, { id: "j2", nombre: "Bea" }] }),
      fila({ employeeId: "b", jefes: [{ id: "j1", nombre: "Andres" }] }),
    ]);
    expect(equipos.map((e) => [e.jefeId, e.filas.length])).toEqual([
      ["j1", 2],
      ["j2", 1],
    ]);
  });

  it("sin jefe va aparte y al final", () => {
    const equipos = equiposDe([
      fila({ employeeId: "a" }),
      fila({ employeeId: "b", jefes: [{ id: "j1", nombre: "Andres" }] }),
    ]);
    expect(equipos[equipos.length - 1].jefeId).toBe(SIN_JEFE);
  });

  it("al auditor, que no recibe nombres, se le rotula Equipo N", () => {
    const equipos = equiposDe([
      fila({ employeeId: "a", jefes: [{ id: "j1", nombre: null }] }),
      fila({ employeeId: "b", jefes: [{ id: "j2", nombre: null }] }),
    ]);
    expect(equipos.map((e, i) => nombreDeEquipo(e, i))).toEqual(["Equipo 1", "Equipo 2"]);
  });
});
