/** @jest-environment jsdom */

import { render, screen, within } from "@testing-library/react";
import DineroListado from "./dinero-listado";
import { formatCurrency } from "@/lib/calculations";
import type { MoneyOverviewRow } from "./dinero/types";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const fila = (parcial: Partial<MoneyOverviewRow> = {}): MoneyOverviewRow => ({
  employeeId: "e1",
  employeeName: "Valentina",
  realName: null,
  active: true,
  jefes: [],
  servicesCount: 1,
  salesTotal: 1000,
  totalCollected: 1000,
  companyCommission: 400,
  finesTotal: 0,
  employeeGrossPay: 600,
  cashOffset: 600,
  netEmployeePay: 0,
  cashOutstanding: 1000,
  debtOutstanding: 100,
  remainingCashDebt: 400,
  cashProvisional: 0,
  balance: -500,
  settlementStatus: "preview",
  confirmedAt: null,
  salesDeltaPct: null,
  ...parcial,
});

function pintar(filas: MoneyOverviewRow[]) {
  render(
    <DineroListado
      filas={filas}
      startDate="2026-11-23"
      endDate="2026-11-29"
      esAdmin
    />,
  );
}

describe("DineroListado: las columnas suman al saldo", () => {
  /*
   * Se le paga, menos efectivo por entregar, menos deuda, igual a saldo. El
   * efectivo que no alcanza a compensarse va en una sola columna: antes salia
   * en "Efectivo" (el exigible entero) y otra vez dentro de "Deuda".
   */
  it("pone el efectivo por entregar en su columna y la deuda sola en la suya", () => {
    pintar([fila()]);
    const renglon = screen.getByText("Valentina").closest("tr")!;
    const celdas = within(renglon).getAllByRole("cell");
    const textos = celdas.map((celda) => celda.textContent);

    // Persona, Servicios, Ingreso, Ganancia, Se le paga, Efectivo, Deuda, Saldo, Estado.
    expect(textos[4]).toBe(formatCurrency(0));
    expect(textos[5]).toBe(formatCurrency(400));
    expect(textos[6]).toBe(formatCurrency(100));
    expect(textos[7]).toBe(formatCurrency(-500));
  });

  it("no pinta el efectivo exigible antes de compensar", () => {
    pintar([fila()]);
    const renglon = screen.getByText("Valentina").closest("tr")!;

    expect(within(renglon).queryByText(formatCurrency(1000), { selector: "span" })).toBeNull();
  });

  it("rotula las columnas con el vocabulario de la cuenta", () => {
    pintar([fila()]);

    expect(screen.getByRole("columnheader", { name: "Se le paga" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Efectivo por entregar" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Deuda" })).toBeTruthy();
  });

  it("el efectivo provisional se anota aparte y no cambia el saldo", () => {
    pintar([fila({ cashProvisional: 300 })]);

    expect(screen.getAllByText(/Provisional/).length).toBeGreaterThan(0);
    const renglon = screen.getByText("Valentina").closest("tr")!;
    expect(within(renglon).getAllByRole("cell")[7].textContent).toBe(formatCurrency(-500));
  });

  it("el pie suma las mismas columnas que las filas", () => {
    pintar([
      fila(),
      fila({
        employeeId: "e2",
        employeeName: "Camila",
        remainingCashDebt: 200,
        debtOutstanding: 0,
        netEmployeePay: 0,
        balance: -200,
      }),
    ]);
    const pie = document.querySelector("tfoot tr")!;
    const celdas = within(pie as HTMLElement).getAllByRole("cell");

    expect(celdas[5].textContent).toBe(formatCurrency(600));
    expect(celdas[6].textContent).toBe(formatCurrency(100));
    expect(celdas[7].textContent).toBe(formatCurrency(-700));
  });
});
