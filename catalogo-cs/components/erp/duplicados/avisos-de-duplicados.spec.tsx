/** @jest-environment jsdom */

import React from "react";
import { cleanup, render } from "@testing-library/react";
import { toast } from "sonner";

import AvisosDeDuplicados from "@/components/erp/duplicados/avisos-de-duplicados";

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

describe("AvisosDeDuplicados", () => {
  it("un duplicado detectado levanta el aviso y lleva a su pantalla", () => {
    render(<AvisosDeDuplicados base="/jefe" />);

    FuenteFalsa.ultima?.emitir({
      type: "receipt.duplicate.detected",
      data: { incidentId: "inc-1" },
    });

    expect(toast.warning).toHaveBeenCalledTimes(1);
    const opciones = (toast.warning as jest.Mock).mock.calls[0][1] as {
      action: { onClick: () => void };
    };
    opciones.action.onClick();
    expect(push).toHaveBeenCalledWith("/jefe/duplicados/inc-1");
    expect(refresh).toHaveBeenCalled();
  });

  it("ignora el resto de eventos y los mal formados", () => {
    render(<AvisosDeDuplicados base="/admin" />);

    FuenteFalsa.ultima?.emitir({ type: "heartbeat" });
    FuenteFalsa.ultima?.onmessage?.({ data: "no es json" });

    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("una resolucion solo refresca la pantalla", () => {
    render(<AvisosDeDuplicados base="/admin" />);

    FuenteFalsa.ultima?.emitir({ type: "receipt.duplicate.resolved", data: {} });

    expect(toast.warning).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("cierra la conexion al desmontar", () => {
    const { unmount } = render(<AvisosDeDuplicados base="/admin" />);
    const fuente = FuenteFalsa.ultima;
    unmount();
    expect(fuente?.close).toHaveBeenCalled();
  });
});
