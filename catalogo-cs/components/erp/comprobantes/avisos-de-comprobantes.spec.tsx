/** @jest-environment jsdom */

import React from "react";
import { cleanup, render } from "@testing-library/react";
import { toast } from "sonner";

import AvisosDeComprobantes from "@/components/erp/comprobantes/avisos-de-comprobantes";

const push = jest.fn();
const refresh = jest.fn();

jest.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
jest.mock("sonner", () => ({ toast: { warning: jest.fn() } }));

class FuenteFalsa {
  static ultima: FuenteFalsa | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = jest.fn();
  constructor(public url: string) {
    FuenteFalsa.ultima = this;
  }
  emitir(payload: object) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

beforeEach(() => {
  (globalThis as unknown as { EventSource: unknown }).EventSource = FuenteFalsa;
});

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe("AvisosDeComprobantes", () => {
  it("un comprobante por autorizar levanta el aviso y lleva a la pantalla del jefe", () => {
    render(<AvisosDeComprobantes base="/jefe" />);

    FuenteFalsa.ultima?.emitir({
      type: "receipt.authorization.requested",
      data: { receiptId: "rec-1", esPrueba: false },
    });

    expect(toast.warning).toHaveBeenCalledTimes(1);
    const [titulo, opciones] = (toast.warning as jest.Mock).mock.calls[0] as [
      string,
      { id: string; action: { onClick: () => void } },
    ];
    expect(titulo).toBe("Comprobante por autorizar");
    // El id funde en uno solo el evento que el admin recibe por dos canales.
    expect(opciones.id).toBe("rec-1");
    opciones.action.onClick();
    expect(push).toHaveBeenCalledWith("/jefe/transferencias");
    expect(refresh).toHaveBeenCalled();
  });

  it("el admin va a su control de transferencias", () => {
    render(<AvisosDeComprobantes base="/admin" />);
    FuenteFalsa.ultima?.emitir({
      type: "receipt.authorization.requested",
      data: { receiptId: "rec-2" },
    });
    (
      (toast.warning as jest.Mock).mock.calls[0][1] as {
        action: { onClick: () => void };
      }
    ).action.onClick();
    expect(push).toHaveBeenCalledWith("/admin/transferencias");
  });

  it("lo de una modelo de prueba no se anuncia como real", () => {
    render(<AvisosDeComprobantes base="/jefe" />);
    FuenteFalsa.ultima?.emitir({
      type: "receipt.authorization.requested",
      data: { receiptId: "rec-3", esPrueba: true },
    });
    expect((toast.warning as jest.Mock).mock.calls[0][0]).toBe(
      "Comprobante de prueba por autorizar",
    );
  });

  it("ignora el resto de eventos y los mal formados", () => {
    render(<AvisosDeComprobantes base="/admin" />);

    FuenteFalsa.ultima?.emitir({ type: "heartbeat" });
    FuenteFalsa.ultima?.emitir({ type: "receipt.duplicate.detected", data: {} });
    FuenteFalsa.ultima?.onmessage?.({ data: "no es json" });

    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("cierra la conexion al desmontar", () => {
    const { unmount } = render(<AvisosDeComprobantes base="/admin" />);
    const fuente = FuenteFalsa.ultima;
    unmount();
    expect(fuente?.close).toHaveBeenCalled();
  });
});
