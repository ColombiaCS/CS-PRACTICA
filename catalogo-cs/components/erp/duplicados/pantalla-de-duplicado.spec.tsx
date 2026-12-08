/** @jest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import PantallaDeDuplicado from "@/components/erp/duplicados/pantalla-de-duplicado";
import { bloquearClienteAction } from "@/lib/actions/clientes";
import { resolverDuplicado } from "@/lib/actions/duplicados";
import type { ComprobanteDelDuplicado, DetalleDeDuplicado } from "@/lib/duplicados";

const push = jest.fn();
const refresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));
jest.mock("next/image", () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/actions/duplicados", () => ({ resolverDuplicado: jest.fn() }));
jest.mock("@/lib/actions/clientes", () => ({ bloquearClienteAction: jest.fn() }));

const comprobante = (id: string, monto: number): ComprobanteDelDuplicado => ({
  id,
  url: `https://media.example.com/${id}.jpg`,
  estado: "APROBADO",
  monto,
  montoEsperado: monto,
  bancoOrigen: "BBVA",
  fechaTransferencia: "2026-12-01",
  claveRastreo: "MBAN01",
  confirmado: id === "rec-1",
  creadoAt: "2026-12-01T16:00:00.000Z",
});

function detalle(extra: Partial<DetalleDeDuplicado> = {}): DetalleDeDuplicado {
  return {
    id: "inc-1",
    receiptId: "rec-2",
    originalReceiptId: "rec-1",
    clienteId: "cli-1",
    cliente: "Carlos",
    servicioId: "11111111-1111-4111-8111-111111111111",
    claveRastreo: "MBAN01",
    estado: "pendiente",
    monto: 500,
    creadoAt: "2026-12-02T16:00:00.000Z",
    resueltoAt: null,
    estadoPrevio: "APROBADO",
    notaResolucion: null,
    resueltoPor: null,
    comprobante: comprobante("rec-2", 500),
    original: comprobante("rec-1", 500),
    bloqueoDelCliente: { bloqueado: false, tipo: null, motivo: null, hasta: null },
    duplicadosDelCliente: 2,
    ...extra,
  };
}

beforeEach(() => {
  (resolverDuplicado as jest.Mock).mockResolvedValue({ ok: true, data: undefined });
  (bloquearClienteAction as jest.Mock).mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe("PantallaDeDuplicado", () => {
  it("muestra ambos comprobantes lado a lado", () => {
    render(<PantallaDeDuplicado base="/admin" detalle={detalle()} />);

    expect(screen.getByText("Comprobante retenido")).toBeDefined();
    expect(screen.getByText("Comprobante anterior")).toBeDefined();
    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.getByText(/2 duplicados de este cliente/)).toBeDefined();
  });

  it("aprobar manda la decision con la nota y vuelve a la lista", async () => {
    render(<PantallaDeDuplicado base="/jefe" detalle={detalle()} />);

    fireEvent.change(screen.getByLabelText(/Nota/), { target: { value: "Era otra compra" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprobar como válido" }));

    await waitFor(() =>
      expect(resolverDuplicado).toHaveBeenCalledWith("inc-1", "aprobar", "Era otra compra"),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/jefe/duplicados"));
  });

  it("descartar usa la decision descartar", async () => {
    render(<PantallaDeDuplicado base="/admin" detalle={detalle()} />);

    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));

    await waitFor(() =>
      expect(resolverDuplicado).toHaveBeenCalledWith("inc-1", "descartar", ""),
    );
  });

  it("un fallo del backend se muestra y no navega", async () => {
    (resolverDuplicado as jest.Mock).mockResolvedValue({
      ok: false,
      error: "Este duplicado ya fue resuelto",
    });
    render(<PantallaDeDuplicado base="/admin" detalle={detalle()} />);

    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));

    expect((await screen.findByRole("alert")).textContent).toContain("ya fue resuelto");
    expect(push).not.toHaveBeenCalled();
  });

  it("bloquear al cliente exige un motivo y usa el bloqueo existente", async () => {
    render(<PantallaDeDuplicado base="/admin" detalle={detalle()} />);
    const boton = screen.getByRole("button", { name: "Bloquear cliente" });
    expect((boton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Motivo del bloqueo/), {
      target: { value: "Reutiliza capturas" },
    });
    fireEvent.click(boton);

    await waitFor(() =>
      expect(bloquearClienteAction).toHaveBeenCalledWith("cli-1", "Reutiliza capturas", undefined),
    );
  });

  it("un duplicado resuelto ya no ofrece decidir", () => {
    render(
      <PantallaDeDuplicado
        base="/admin"
        detalle={detalle({
          estado: "descartado",
          resueltoPor: "Ana",
          resueltoAt: "2026-12-03T10:00:00.000Z",
        })}
      />,
    );

    expect(screen.queryByRole("button", { name: "Descartar" })).toBeNull();
    expect(screen.getByText(/por Ana/)).toBeDefined();
  });

  it("un cliente ya bloqueado no ofrece bloquear otra vez", () => {
    render(
      <PantallaDeDuplicado
        base="/admin"
        detalle={detalle({
          bloqueoDelCliente: { bloqueado: true, tipo: "permanent_ban", motivo: "Fraude", hasta: null },
        })}
      />,
    );

    expect(screen.queryByRole("button", { name: "Bloquear cliente" })).toBeNull();
    expect(screen.getByText(/Ya está bloqueado: Fraude/)).toBeDefined();
  });
});
