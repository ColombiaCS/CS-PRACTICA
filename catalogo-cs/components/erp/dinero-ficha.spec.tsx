/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";
import DineroFicha from "./dinero-ficha";
import type { EmployeeMoneyDetail } from "./dinero/types";

jest.mock("@/app/admin/dinero/actions", () => ({
  marcarComoPagada: jest.fn(),
  deshacerLiquidacion: jest.fn(),
  abonarDeuda: jest.fn(),
  crearDeuda: jest.fn(),
  deshacerAbono: jest.fn(),
  deshacerDeuda: jest.fn(),
  registrarEfectivo: jest.fn(),
  deshacerEfectivo: jest.fn(),
  cerrarObligacion: jest.fn(),
}));
jest.mock("@/app/admin/liquidations/actions", () => ({
  getDebts: jest.fn().mockResolvedValue([]),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/components/erp/dinero/tendencia-chart", () => ({
  __esModule: true,
  default: () => null,
}));

function detalle(estado: "preview" | "confirmed"): EmployeeMoneyDetail {
  return {
    employee: { id: "e1", name: "Ana QA" },
    period: { startDate: "2026-11-16", endDate: "2026-11-22" },
    finalCut: {
      finesTotal: 0,
      totalCollected: 0,
      calculatedExtras: 0,
      companyCommission: 0,
      customerTransportCharges: 0,
    },
    weeklySettlement: {
      status: estado,
      grossEmployeePay: 0,
      cashOutstanding: 0,
      cashOffset: 0,
      netEmployeePay: 0,
      remainingCashDebt: 0,
      confirmedAt: null,
    },
    performance: {
      servicesCount: 0,
      averageTicket: 0,
      daysWorked: 0,
      servicesPerActiveDay: 0,
      cancelledCount: 0,
      cancelRate: 0,
    },
    paymentMix: { cash: 0, transfer: 0, card: 0 },
    comparison: {
      previous: { salesTotal: 0, employeeGrossPay: 0, servicesCount: 0 },
      deltas: { salesTotal: null, employeeGrossPay: null, servicesCount: null },
    },
    trend: [],
    debts: [],
    cashObligations: [],
    cashPayments: [],
    balance: {
      netEmployeePay: 0,
      debtOutstanding: 0,
      cashOutstanding: 0,
      remainingCashDebt: 0,
      cashProvisional: 0,
      total: 0,
    },
  } as unknown as EmployeeMoneyDetail;
}

describe("DineroFicha en modo lectura", () => {
  it("sin liquidar no ofrece marcar como pagada ni registrar", () => {
    render(
      <DineroFicha detalle={detalle("preview")} startDate="2026-11-16" endDate="2026-11-22" esAdmin={false} soloLectura rutaBase="/auditor" />,
    );
    expect(screen.getByText("Ana QA")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Marcar como pagada/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Registrar/ })).toBeNull();
  });

  it("liquidada no ofrece deshacer y el enlace vuelve al area del auditor", () => {
    render(
      <DineroFicha detalle={detalle("confirmed")} startDate="2026-11-16" endDate="2026-11-22" esAdmin={false} soloLectura rutaBase="/auditor" />,
    );
    expect(screen.queryByRole("button", { name: /Deshacer/ })).toBeNull();
    const volver = screen.getByRole("link", { name: /Volver al listado/ });
    expect(volver.getAttribute("href")).toBe("/auditor/dinero?start=2026-11-16&end=2026-11-22");
  });

  it("sin soloLectura el admin conserva marcar como pagada", () => {
    render(
      <DineroFicha detalle={detalle("preview")} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );
    expect(screen.getByRole("button", { name: /Marcar como pagada/ })).toBeTruthy();
  });
});

describe("DineroFicha ante un fallo de la accion", () => {
  it("muestra el mensaje en espanol que devolvio el servidor en vez de uno generico", async () => {
    const { marcarComoPagada } = jest.requireMock("@/app/admin/dinero/actions");
    const { toast } = jest.requireMock("sonner");
    marcarComoPagada.mockResolvedValueOnce({
      falloDeAccion: "El abono supera el saldo pendiente",
    });
    render(
      <DineroFicha detalle={detalle("preview")} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Marcar como pagada/ }));
    });
    expect(toast.error).toHaveBeenCalledWith("El abono supera el saldo pendiente");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("DineroFicha confirma con el porcentaje a deuda", () => {
  const deudaPendiente = {
    id: "d1",
    employeeId: "e1",
    amount: 500,
    description: "Prestamo",
    status: "pending",
    createdAt: "2026-11-10T12:00:00Z",
    paidAmount: 0,
    remainingAmount: 500,
    payments: [],
  };

  function conGanancia() {
    const base = detalle("preview");
    base.weeklySettlement.grossEmployeePay = 1000;
    return base;
  }

  it("envia el porcentaje elegido y no un 0 fijo", async () => {
    const { getDebts } = jest.requireMock("@/app/admin/liquidations/actions");
    const { marcarComoPagada } = jest.requireMock("@/app/admin/dinero/actions");
    getDebts.mockResolvedValueOnce([deudaPendiente]);
    marcarComoPagada.mockResolvedValueOnce({ id: "s1" });
    render(
      <DineroFicha detalle={conGanancia()} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );

    const deslizador = await screen.findByRole("slider");
    fireEvent.change(deslizador, { target: { value: "50" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Marcar como pagada/ }));
    });

    expect(marcarComoPagada).toHaveBeenLastCalledWith("e1", "2026-11-16", "2026-11-22", 50);
  });

  it("sin tocar el selector confirma con 0 %", async () => {
    const { marcarComoPagada } = jest.requireMock("@/app/admin/dinero/actions");
    marcarComoPagada.mockResolvedValueOnce({ id: "s1" });
    render(
      <DineroFicha detalle={conGanancia()} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Marcar como pagada/ }));
    });

    expect(marcarComoPagada).toHaveBeenLastCalledWith("e1", "2026-11-16", "2026-11-22", 0);
  });

  it("el auditor no ve el selector de porcentaje ni el boton", async () => {
    render(
      <DineroFicha detalle={conGanancia()} startDate="2026-11-16" endDate="2026-11-22" esAdmin={false} soloLectura rutaBase="/auditor" />,
    );

    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: /Marcar como pagada/ })).toBeNull();
  });
});

describe("DineroFicha: saldo con efectivo por entregar", () => {
  it("rotula el efectivo por entregar con la cifra viva y no con la exigible", () => {
    const base = detalle("preview");
    base.balance.cashOutstanding = 900;
    base.balance.remainingCashDebt = 300;
    base.balance.total = -300;
    render(
      <DineroFicha detalle={base} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );

    expect(screen.getAllByText("Efectivo por entregar").length).toBeGreaterThan(0);
    expect(screen.queryByText("Efectivo que no ha entregado")).toBeNull();
  });
});
