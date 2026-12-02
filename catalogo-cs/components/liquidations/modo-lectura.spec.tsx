/** @jest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/react";
import DebtManager from "./debt-manager";
import DriverSettlementPanel from "./driver-settlement-panel";
import type { DriverLiquidationReport, LiquidationDebt } from "./types";

jest.mock("@/app/admin/liquidations/actions", () => ({
  addDebtPayment: jest.fn(),
  createDebt: jest.fn(),
  deleteDebt: jest.fn(),
  deleteDebtPayment: jest.fn(),
  getDebts: jest.fn(),
  confirmDriverSettlement: jest.fn(),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDebts } = require("@/app/admin/liquidations/actions") as {
  getDebts: jest.Mock;
};

const deuda: LiquidationDebt = {
  id: "d1",
  employeeId: "e1",
  amount: 1000,
  description: "Prestamo QA",
  status: "pending",
  createdAt: "2026-11-10T12:00:00Z",
  paidAmount: 200,
  remainingAmount: 800,
  payments: [{ id: "p1", amount: 200, note: null, createdAt: "2026-11-11T12:00:00Z" }],
};

describe("DebtManager", () => {
  beforeEach(() => getDebts.mockResolvedValue([deuda]));

  it("con soloLectura no ofrece prestamo, abono ni borrado", async () => {
    render(<DebtManager employeeId="e1" employeeName="Ana" soloLectura />);
    expect(await screen.findByText("Prestamo QA")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Nuevo préstamo/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Registrar abono/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Abonar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Retirar deuda/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Eliminar abono/ })).toBeNull();
  });

  it("sin soloLectura conserva los controles", async () => {
    render(<DebtManager employeeId="e1" employeeName="Ana" />);
    await waitFor(() => expect(screen.getByText("Prestamo QA")).toBeTruthy());
    expect(screen.getByRole("button", { name: /Nuevo préstamo/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Registrar abono/ })).toBeTruthy();
  });
});

describe("DriverSettlementPanel", () => {
  const reporte: DriverLiquidationReport = {
    driver: { id: "dr1", name: "Chofer QA" },
    period: { startDate: "2026-10-12", endDate: "2026-10-18" },
    trips: [],
    weeklySettlement: { status: "pending", totalPay: 100, confirmedAt: null },
  } as unknown as DriverLiquidationReport;
  const periodo = { start: new Date("2026-10-12"), end: new Date("2026-10-18") };

  it("con soloLectura no ofrece confirmar la liquidacion", () => {
    render(<DriverSettlementPanel report={reporte} period={periodo} onConfirmed={() => {}} soloLectura />);
    expect(screen.getByText("Total de la semana")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Confirmar/ })).toBeNull();
  });

  it("sin soloLectura ofrece confirmar", () => {
    render(<DriverSettlementPanel report={reporte} period={periodo} onConfirmed={() => {}} />);
    expect(screen.getByRole("button", { name: /Confirmar liquidación semanal/ })).toBeTruthy();
  });
});
