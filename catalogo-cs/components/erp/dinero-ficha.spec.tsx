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
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
// El corte de la seccion Servicios tiene sus propias pruebas.
jest.mock("@/components/liquidations/cut-comparison", () => ({
  __esModule: true,
  default: () => <div>Comparacion de la semana</div>,
}));
jest.mock("@/components/liquidations/corte-simulacion", () => ({
  __esModule: true,
  default: () => <div>Simulacion del corte</div>,
}));
jest.mock("@/components/erp/comprobantes-transferencia", () => ({
  __esModule: true,
  default: () => <div>Comprobantes de la semana</div>,
}));
jest.mock("@/components/erp/dinero/tendencia-chart", () => ({
  __esModule: true,
  default: () => null,
}));

function detalle(estado: "preview" | "confirmed"): EmployeeMoneyDetail {
  return {
    employee: { id: "e1", name: "Ana QA" },
    period: { startDate: "2026-11-16", endDate: "2026-11-22" },
    finalCut: {
      count: 1,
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
    officeRecords: [],
    employeeRecords: [],
    serviceDiscrepancies: [],
    commissionSettings: { cardExtraCommissionPercentage: 15, cardExtraCommissionThreshold: 1000 },
    cuenta: {
      generado: {
        filas: [
          { clave: "servicios", etiqueta: "Servicios", signo: "+", importe: 1000 },
          { clave: "extras", etiqueta: "Extras cobrados", signo: "+", importe: 0 },
        ],
        total: 1000,
        comoSeCobro: { efectivo: 400, transferencia: 600, tarjeta: 0 },
      },
      ganancia: {
        filas: [{ clave: "parte-servicios", etiqueta: "Su parte de los servicios", signo: "+", importe: 600 }],
        total: 600,
        multaNoCubierta: 0,
        diferenciaConLoLiquidado: 0,
      },
      corte: {
        filas: [
          { clave: "ganancia", etiqueta: "Su ganancia", signo: "+", importe: 600 },
          { clave: "efectivo-compensado", etiqueta: "Efectivo compensado", signo: "-", importe: 200 },
        ],
        total: 400,
        efectivoExigible: 300,
        porcentajeADeuda: 0,
      },
      pendiente: { efectivoPorEntregar: 100, deudaViva: 50, efectivoProvisional: 30 },
      saldo: {
        filas: [
          { clave: "se-le-paga", etiqueta: "Se le paga", signo: "+", importe: 400 },
          { clave: "efectivo-por-entregar", etiqueta: "Efectivo por entregar", signo: "-", importe: 100 },
          { clave: "deuda-viva", etiqueta: "Deuda viva", signo: "-", importe: 50 },
        ],
        total: 250,
      },
      paraLaCasa: { comision: 400, transporteNeto: 0, promocion: 0 },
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
    // Sin deuda el desplegable no se ofrece: estas pruebas parten de que hay.
    base.balance.debtOutstanding = 500;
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

describe("DineroFicha: destinar paga a la deuda", () => {
  it("sin deuda no ofrece el desplegable", () => {
    render(
      <DineroFicha detalle={detalle("preview")} startDate="2026-11-16" endDate="2026-11-22" esAdmin />,
    );
    expect(screen.queryByText("Destinar parte de su paga a la deuda")).toBeNull();
  });

  it("con deuda lo ofrece", () => {
    const base = detalle("preview");
    base.balance.debtOutstanding = 300;
    render(<DineroFicha detalle={base} startDate="2026-11-16" endDate="2026-11-22" esAdmin />);
    expect(screen.getByText("Destinar parte de su paga a la deuda")).toBeTruthy();
  });
});

describe("DineroFicha: la cuenta de la semana", () => {
  function pintar(parcial: Partial<React.ComponentProps<typeof DineroFicha>> = {}) {
    render(
      <DineroFicha
        detalle={detalle("preview")}
        startDate="2026-11-16"
        endDate="2026-11-22"
        esAdmin
        {...parcial}
      />,
    );
  }

  it("abre en la cuenta y el saldo grande viene del servidor", () => {
    pintar();
    expect(screen.getByRole("tab", { name: "Cuenta" }).getAttribute("aria-selected")).toBe("true");
    // Una fila y un subtotal por seccion; los subtotales llegan calculados.
    expect(screen.getByText("Generado")).toBeTruthy();
    // Subtotal de la seccion B y primera fila de la C: la cuenta se encadena.
    expect(screen.getAllByText("Su ganancia")).toHaveLength(2);
    expect(screen.getAllByText("Saldo").length).toBeGreaterThan(0);
  });

  it("una fila en cero no aparece, pero los subtotales si", () => {
    pintar();
    expect(screen.queryByText("Extras cobrados")).toBeNull();
    expect(screen.getByText("Servicios (1)")).toBeTruthy();
  });

  it("el efectivo y la deuda pendientes no se repiten fuera de la cuenta; solo el provisional", () => {
    pintar();
    expect(screen.queryByText("Pendiente después del corte")).toBeNull();
    expect(screen.getByText(/Efectivo provisional:/)).toBeTruthy();
  });

  it("servicios aparece una vez como pestana, sin contador duplicado", () => {
    pintar();
    expect(screen.getByRole("tab", { name: "Servicios" })).toBeTruthy();
  });

  it("cambia de seccion sin recargar y arranca en la que pide la direccion", () => {
    pintar({ seccionInicial: "servicios" });
    expect(screen.getByText("Comparacion de la semana")).toBeTruthy();
    expect(screen.getByText("Comprobantes de la semana")).toBeTruthy();
    expect(screen.getByText("Simulacion del corte")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Deudas" }));
    expect(screen.queryByText("Comparacion de la semana")).toBeNull();
  });

  it("el selector de semana conserva la seccion abierta", () => {
    pintar({ seccionInicial: "servicios" });
    const anterior = screen.getByRole("link", { name: "Semana anterior" });
    expect(anterior.getAttribute("href")).toBe(
      "/admin/dinero/e1?start=2026-11-09&end=2026-11-15&seccion=servicios",
    );
  });

  it("el auditor ve los servicios sin comprobantes ni simulador", () => {
    pintar({ seccionInicial: "servicios", esAdmin: false, soloLectura: true, rutaBase: "/auditor" });
    expect(screen.getByText("Comparacion de la semana")).toBeTruthy();
    expect(screen.queryByText("Comprobantes de la semana")).toBeNull();
    expect(screen.queryByText("Simulacion del corte")).toBeNull();
  });
});
