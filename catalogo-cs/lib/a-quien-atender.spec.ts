import type { MoneyOverviewRow } from "@/components/erp/dinero/types";
import {
  descripcionDeAtencion,
  MAXIMO_POR_ATENDER,
  quienAtender,
} from "./a-quien-atender";

const fila = (parcial: Partial<MoneyOverviewRow>): MoneyOverviewRow => ({
  employeeId: "e",
  employeeName: "Persona",
  realName: null,
  active: true,
  jefes: [],
  servicesCount: 0,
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

describe("a quién atender", () => {
  it("pone primero a quien debe y despues a quien hay que pagar", () => {
    const lista = quienAtender([
      fila({ employeeId: "paga", netEmployeePay: 5200, balance: 5200 }),
      fila({
        employeeId: "debe",
        remainingCashDebt: 4150,
        balance: -4150,
      }),
    ]);

    expect(lista.map((p) => p.employeeId)).toEqual(["debe", "paga"]);
    expect(lista[0]).toMatchObject({ motivo: "debe", importe: 4150, origen: "efectivo" });
    expect(lista[1]).toMatchObject({ motivo: "sin_liquidar", importe: 5200 });
  });

  it("ordena a quien debe por el saldo mas en contra", () => {
    const lista = quienAtender([
      fila({ employeeId: "poco", balance: -100, debtOutstanding: 100 }),
      fila({ employeeId: "mucho", balance: -900, debtOutstanding: 900 }),
    ]);

    expect(lista.map((p) => p.employeeId)).toEqual(["mucho", "poco"]);
  });

  it("no incluye a quien ya esta liquidado o al dia", () => {
    const lista = quienAtender([
      fila({
        employeeId: "liquidada",
        settlementStatus: "confirmed",
        netEmployeePay: 800,
        balance: 800,
      }),
      fila({ employeeId: "al-dia" }),
    ]);

    expect(lista).toEqual([]);
  });

  it("lo provisional no mueve a nadie a la lista", () => {
    const lista = quienAtender([fila({ cashProvisional: 9000 })]);

    expect(lista).toEqual([]);
  });

  it("se queda con las cinco primeras", () => {
    const filas = Array.from({ length: 8 }, (_, i) =>
      fila({
        employeeId: `p${i}`,
        remainingCashDebt: 100 + i,
        balance: -(100 + i),
      }),
    );

    expect(quienAtender(filas)).toHaveLength(MAXIMO_POR_ATENDER);
  });

  it("describe de que esta hecho lo que debe", () => {
    const [a, b, c] = quienAtender([
      fila({ employeeId: "a", remainingCashDebt: 1, debtOutstanding: 1, balance: -3 }),
      fila({ employeeId: "b", debtOutstanding: 1, balance: -2 }),
      fila({ employeeId: "c", remainingCashDebt: 1, balance: -1 }),
    ]);

    expect(descripcionDeAtencion(a)).toBe("Debe entre efectivo y deuda");
    expect(descripcionDeAtencion(b)).toBe("Debe en deuda");
    expect(descripcionDeAtencion(c)).toBe("Debe en efectivo");
  });
});
