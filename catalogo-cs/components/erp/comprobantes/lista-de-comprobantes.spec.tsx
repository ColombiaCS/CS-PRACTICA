/** @jest-environment jsdom */

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";

import ListaDeComprobantes from "@/components/erp/comprobantes/lista-de-comprobantes";
import type {
  ComprobantePorAutorizar,
  EstadoDeLaBandeja,
} from "@/lib/comprobantes-por-autorizar";

const refresh = jest.fn();

jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("@/lib/actions/transferencias", () => ({ marcarTransferencia: jest.fn() }));
jest.mock("@/lib/actions/evidence", () => ({
  getReceiptBankAccounts: jest.fn(),
  confirmReceiptCep: jest.fn(),
  applyConfirmedGroupReceipt: jest.fn(),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

function fila(extra: Partial<ComprobantePorAutorizar> = {}): ComprobantePorAutorizar {
  return {
    id: "rec-1",
    conversationId: "conv-1",
    servicioId: "11111111-2222-4333-8444-555555555555",
    serviceType: "individual",
    cliente: "Cliente Uno",
    estado: "APROBADO",
    tipoCobro: "reserva",
    url: "https://media.example.com/foto.jpg",
    monto: 2500,
    montoEsperado: 2600,
    bancoOrigen: null,
    bancoDestino: null,
    cuentaDestino: null,
    claveRastreo: null,
    referencia: null,
    fechaTransferencia: null,
    observaciones: null,
    ubicacionPorAprobar: false,
    confirmadoAt: null,
    esPrueba: false,
    creadoAt: "2026-12-08T15:00:00.000Z",
    ...extra,
  };
}

function montar(items: ComprobantePorAutorizar[], estado: EstadoDeLaBandeja = "pendiente") {
  return render(<ListaDeComprobantes base="/jefe" estado={estado} pendientes={items.length} items={items} />);
}

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe("ListaDeComprobantes", () => {
  it("cada pestaña lleva a su filtro y el contador es el de pendientes", () => {
    montar([fila()]);
    expect(screen.getByRole("link", { name: "Pendientes (1)" }).getAttribute("href")).toBe(
      "/jefe/transferencias",
    );
    expect(screen.getByRole("link", { name: "Autorizados" }).getAttribute("href")).toBe(
      "/jefe/transferencias?estado=autorizado",
    );
    expect(screen.getByRole("link", { name: "Rechazados" }).getAttribute("href")).toBe(
      "/jefe/transferencias?estado=rechazado",
    );
  });

  it("el estado vacio de cada pestaña es sobrio y distinto", () => {
    montar([], "rechazado");
    expect(screen.getByText("Todavía no hay comprobantes rechazados.")).toBeTruthy();
  });

  it("la tarjeta muestra monto esperado contra detectado y el boton de Banxico", () => {
    montar([fila()]);
    expect(screen.getByText("Monto esperado")).toBeTruthy();
    expect(screen.getByText("Monto detectado")).toBeTruthy();
    const banxico = screen.getByRole("link", { name: /Consultar CEP en Banxico/ });
    expect(banxico.getAttribute("href")).toBe("https://www.banxico.org.mx/cep/");
  });

  it("la lectura de la IA es una pista: la autorizacion sigue siendo manual", () => {
    montar([fila()]);
    expect(screen.getByText("La foto parece correcta")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revisar datos" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^aprobar$/i })).toBeNull();
  });

  it("un comprobante ya autorizado no ofrece volver a consultar el CEP", () => {
    montar([fila({ confirmadoAt: "2026-12-08T16:00:00.000Z" })], "autorizado");
    expect(screen.getAllByText("Autorizado").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Consultar CEP en Banxico/ })).toBeNull();
  });

  it("marca como de prueba lo que es de una modelo de prueba", () => {
    montar([fila({ esPrueba: true })]);
    expect(screen.getByText("Prueba")).toBeTruthy();
  });

  it("sin servicio vinculado manda al chat a aceptar la reserva", () => {
    montar([fila({ servicioId: null })]);
    expect(screen.getByText(/Aún no hay servicio vinculado/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir a los chats" }).getAttribute("href")).toBe(
      "/jefe/chats-web",
    );
  });
});
