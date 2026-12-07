/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";

import {
  cambiarEstadoFinalAction,
  corregirServicioAction,
} from "@/lib/actions/correcciones-del-servicio";
import CorregirServicio, { type ServicioCorregible } from "./corregir-servicio";

const refresh = jest.fn();

jest.mock("@/lib/actions/correcciones-del-servicio", () => ({
  corregirServicioAction: jest.fn(),
  cambiarEstadoFinalAction: jest.fn(),
  corregirExtraAction: jest.fn(),
  quitarExtraAction: jest.fn(),
  corregirExtensionAction: jest.fn(),
  quitarExtensionAction: jest.fn(),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

const SERVICIO: ServicioCorregible = {
  id: "s1",
  estado: "finalizado",
  serviceType: "individual",
  metodoPago: "efectivo",
  duracionPactadaHoras: "2.00",
  duracionFinalHoras: "2.00",
  precioBaseHoraPactado: "1000.00",
  descuentoClientePorcentaje: "0.00",
  customerTransportCharge: 100,
  horaInicioServicio: "2026-12-01T16:00:00.000Z",
  horaFinServicio: "2026-12-01T18:00:00.000Z",
};

function abrir(servicio = SERVICIO) {
  render(<CorregirServicio servicio={servicio} extras={[]} extensiones={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
}

describe("CorregirServicio", () => {
  beforeEach(() => jest.clearAllMocks());

  it("no muestra los campos hasta abrir la seccion", () => {
    render(<CorregirServicio servicio={SERVICIO} extras={[]} extensiones={[]} />);
    expect(screen.queryByLabelText("Precio base por hora")).toBeNull();
  });

  it("rechaza horas que no son multiplo de 0.25 y no llama al backend", () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Duración pactada (h)"), { target: { value: "1.3" } });
    fireEvent.click(screen.getByRole("button", { name: "Revisar cambios" }));

    expect(screen.getByRole("alert").textContent).toMatch(/múltiplos de 0.25/);
    expect(corregirServicioAction).not.toHaveBeenCalled();
  });

  it("avisa cuando no hay cambios", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Revisar cambios" }));
    expect(corregirServicioAction).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Guardar corrección" })).toBeNull();
  });

  it("manda solo lo que cambio, con el motivo, y refresca", async () => {
    (corregirServicioAction as jest.Mock).mockResolvedValue({
      ok: true,
      data: { changed: true, sincronizado: true },
    });
    abrir();
    fireEvent.change(screen.getByLabelText("Precio base por hora"), { target: { value: "1200" } });
    fireEvent.click(screen.getByRole("button", { name: "Revisar cambios" }));
    fireEvent.change(screen.getByLabelText(/Por qué se corrige/), {
      target: { value: "El cliente acordo otro precio" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
    });

    expect(corregirServicioAction).toHaveBeenCalledWith(
      "s1",
      { precioBaseHoraPactado: 1200 },
      "El cliente acordo otro precio",
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("exige un motivo de diez caracteres antes de mandar", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Precio base por hora"), { target: { value: "1200" } });
    fireEvent.click(screen.getByRole("button", { name: "Revisar cambios" }));
    fireEvent.change(screen.getByLabelText(/Por qué se corrige/), { target: { value: "corto" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
    });
    expect(corregirServicioAction).not.toHaveBeenCalled();
  });

  it("un servicio finalizado ofrece pasar a cancelado y nunca a un estado abierto", async () => {
    (cambiarEstadoFinalAction as jest.Mock).mockResolvedValue({
      ok: true,
      data: { changed: true },
    });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Pasar a cancelado" }));
    fireEvent.change(screen.getByLabelText(/Por qué hay que cancelar/), {
      target: { value: "Se cobro por error al cliente" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancelar el servicio" }));
    });

    expect(cambiarEstadoFinalAction).toHaveBeenCalledWith(
      "s1",
      "cancelado",
      "Se cobro por error al cliente",
      undefined,
    );
    expect(screen.queryByText(/en curso/i)).toBeNull();
  });

  it("un servicio grupal solo corrige horas reales", () => {
    abrir({ ...SERVICIO, serviceType: "grupal" });
    expect(screen.queryByLabelText("Precio base por hora")).toBeNull();
    expect(screen.getByLabelText("Hora de fin real")).toBeTruthy();
  });
});
