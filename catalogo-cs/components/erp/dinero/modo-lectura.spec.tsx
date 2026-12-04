/** @jest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import PanelDeudas from "./panel-deudas";
import PanelEfectivo from "./panel-efectivo";
import type { LiquidationDebt } from "@/components/liquidations/types";
import type { CashObligation, CashPayment } from "./types";

jest.mock("@/app/admin/dinero/actions", () => ({
  abonarDeuda: jest.fn(),
  crearDeuda: jest.fn(),
  deshacerAbono: jest.fn(),
  deshacerDeuda: jest.fn(),
  registrarEfectivo: jest.fn(),
  deshacerEfectivo: jest.fn(),
  cerrarObligacion: jest.fn(),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

/*
 * El perfil de auditor solo mira: los controles de escritura no se
 * deshabilitan, se ocultan. Estas pruebas fijan que "Registrar", "Abonar",
 * "Confirmar" y "Deshacer" no se renderizan con soloLectura y que siguen
 * estando sin ella.
 */
const deuda: LiquidationDebt = {
  id: "d1",
  employeeId: "e1",
  amount: 1000,
  description: "Prestamo",
  status: "pending",
  createdAt: "2026-11-10T12:00:00Z",
  paidAmount: 200,
  remainingAmount: 800,
  payments: [{ id: "p1", amount: 200, note: null, createdAt: "2026-11-11T12:00:00Z" }],
};

const obligacion: CashObligation = {
  id: "o1",
  serviceId: "12345678-aaaa-bbbb-cccc-123456789012",
  employeeId: "e1",
  amount: 500,
  paidAmount: 0,
  status: "pending",
  calculationStatus: "ready",
  pendingReason: null,
  serviceDate: "2026-11-12T12:00:00Z",
  createdAt: "2026-11-12T12:00:00Z",
};

const abono: CashPayment = {
  id: "c1",
  employeeId: "e1",
  amount: 100,
  note: null,
  origin: "physical",
  createdAt: "2026-11-13T12:00:00Z",
  revertedAt: null,
  revertedByUserId: null,
  revertedReason: null,
};

const textosDeEscritura = [/Registrar/, /Abonar/, /Confirmar/, /Deshacer/, /Dar por entregada/];

function sinBotonesDeEscritura() {
  for (const texto of textosDeEscritura) {
    expect(screen.queryByRole("button", { name: texto })).toBeNull();
  }
}

describe("PanelDeudas", () => {
  it("con soloLectura muestra la deuda y sus abonos sin controles de escritura", () => {
    render(<PanelDeudas employeeId="e1" deudas={[deuda]} esAdmin soloLectura />);
    fireEvent.click(screen.getByRole("button", { name: "Ver movimientos" }));
    expect(screen.getByText("Prestamo")).toBeTruthy();
    sinBotonesDeEscritura();
  });

  it("sin soloLectura conserva los controles", () => {
    render(<PanelDeudas employeeId="e1" deudas={[deuda]} esAdmin />);
    fireEvent.click(screen.getByRole("button", { name: "Ver movimientos" }));
    expect(screen.getByRole("button", { name: "Registrar deuda" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Abonar" })).toBeTruthy();
  });
});

describe("PanelEfectivo", () => {
  it("con soloLectura muestra el efectivo y las entregas sin controles de escritura", () => {
    render(
      <PanelEfectivo employeeId="e1" obligaciones={[obligacion]} abonos={[abono]} esAdmin soloLectura />,
    );
    expect(screen.getByText("Efectivo por entregar")).toBeTruthy();
    sinBotonesDeEscritura();
  });

  it("sin soloLectura conserva los controles", () => {
    render(<PanelEfectivo employeeId="e1" obligaciones={[obligacion]} abonos={[abono]} esAdmin />);
    expect(screen.getByRole("button", { name: "Registrar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dar por entregada" })).toBeTruthy();
  });
});

describe("PanelEfectivo: acciones sin recorte", () => {
  /*
   * A 1400 px las tarjetas son angostas y las acciones vivian en una cuarta
   * columna que quedaba tras el scroll interno ("Dar entre...", "Desha...").
   * Ahora van dentro de la celda de la fila y envuelven.
   */
  it("las acciones no tienen columna propia y envuelven dentro de su celda", () => {
    render(<PanelEfectivo employeeId="e1" obligaciones={[obligacion]} abonos={[abono]} esAdmin />);

    // Obligaciones y entregas: 2 columnas. El estado va bajo el servicio y el
    // origen bajo la fecha (a 1280 px una tercera columna se cortaba).
    const tablas = Array.from(document.querySelectorAll("table"));
    expect(tablas.map((t) => t.querySelectorAll("thead th").length)).toEqual([2, 2]);
    expect(screen.queryByRole("columnheader", { name: "Origen" })).toBeNull();
    expect(screen.getByText("En mano")).toBeTruthy();
    for (const nombre of ["Dar por entregada", "Deshacer"]) {
      const boton = screen.getByRole("button", { name: nombre });
      expect(boton.closest("td")).toBeTruthy();
      expect(boton.parentElement!.className).toContain("flex-wrap");
    }
  });
});
