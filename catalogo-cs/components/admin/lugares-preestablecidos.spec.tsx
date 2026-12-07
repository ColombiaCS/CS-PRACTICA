/** @jest-environment jsdom */

import { act, fireEvent, render, screen, within } from "@testing-library/react";

import type { PresetLocation } from "@/app/admin/transport/actions";
import LugaresPreestablecidos, { filtrarLugares } from "./lugares-preestablecidos";

const cambiarVetoDeLugar = jest.fn();
jest.mock("@/app/admin/transport/actions", () => ({
  cambiarVetoDeLugar: (...args: unknown[]) => cambiarVetoDeLugar(...args),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

function lugar(extra: Partial<PresetLocation> = {}): PresetLocation {
  return {
    id: "l1",
    name: "Motel Uno",
    address: "Calle 1",
    latitude: 20.5,
    longitude: -100.4,
    active: true,
    sortOrder: 0,
    transportCharge: 600,
    radiusM: 200,
    vetoed: false,
    vetoedReason: null,
    vetoedAt: null,
    ...extra,
  };
}

const LUGARES = [
  lugar(),
  lugar({ id: "l2", name: "Motel Local", transportCharge: 0, radiusM: 0 }),
  lugar({ id: "l3", name: "Motel Venus", vetoed: true, vetoedReason: "Agresión a una modelo" }),
];

function pintar(onCambio = jest.fn()) {
  render(
    <LugaresPreestablecidos
      lugares={LUGARES}
      onEditar={jest.fn()}
      onNuevo={jest.fn()}
      onEliminar={jest.fn()}
      onCambio={onCambio}
    />,
  );
  return { onCambio };
}

/** El boton de confirmar vive junto a su campo de motivo, no en otra tarjeta. */
function confirmar(pregunta: string, etiqueta: string) {
  const formulario = screen.getByLabelText(pregunta).parentElement as HTMLElement;
  return within(formulario).getByRole("button", { name: etiqueta });
}

describe("LugaresPreestablecidos", () => {
  beforeEach(() => cambiarVetoDeLugar.mockReset());

  it("muestra el cargo de cada lugar y la insignia de vetado", () => {
    pintar();
    expect(screen.getAllByText("Transporte $600")).toHaveLength(2);
    expect(screen.getByText("Sin cargo de transporte")).toBeTruthy();
    expect(screen.getByText("Vetado")).toBeTruthy();
    expect(screen.getByText("Motivo: Agresión a una modelo")).toBeTruthy();
  });

  it("muestra el radio de cobro por cercanía de cada lugar y avisa cuando está apagado", () => {
    pintar();
    expect(screen.getAllByText("Cobro por cercanía: hasta 200 m")).toHaveLength(2);
    expect(screen.getByText("Sin cobro por cercanía")).toBeTruthy();
  });

  it("el filtro de vetados deja solo los vetados", () => {
    pintar();
    fireEvent.click(screen.getByRole("button", { name: /Vetados/ }));
    expect(screen.getByText("Motel Venus")).toBeTruthy();
    expect(screen.queryByText("Motel Uno")).toBeNull();
  });

  it("filtrarLugares no cuenta como activo a un vetado", () => {
    const activos = filtrarLugares(LUGARES, "activos").map((l) => l.id);
    expect(activos).toEqual(["l1", "l2"]);
  });

  it("vetar exige motivo de 10 caracteres y manda el motivo", async () => {
    cambiarVetoDeLugar.mockResolvedValue({ ok: true, data: lugar({ vetoed: true }) });
    const { onCambio } = pintar();

    fireEvent.click(screen.getAllByRole("button", { name: "Vetar" })[0]);
    fireEvent.change(screen.getByLabelText("¿Por qué se veta Motel Uno?"), {
      target: { value: "corto" },
    });
    await act(async () => {
      fireEvent.click(confirmar("¿Por qué se veta Motel Uno?", "Vetar"));
    });
    expect(cambiarVetoDeLugar).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("¿Por qué se veta Motel Uno?"), {
      target: { value: "Cliente agredido en el lugar" },
    });
    await act(async () => {
      fireEvent.click(confirmar("¿Por qué se veta Motel Uno?", "Vetar"));
    });

    expect(cambiarVetoDeLugar).toHaveBeenCalledWith("l1", true, "Cliente agredido en el lugar");
    expect(onCambio).toHaveBeenCalledWith(expect.objectContaining({ id: "l1", vetoed: true }));
  });

  it("quitar el veto tambien pide motivo", async () => {
    cambiarVetoDeLugar.mockResolvedValue({ ok: true, data: lugar({ id: "l3" }) });
    pintar();

    fireEvent.click(screen.getByRole("button", { name: "Quitar veto" }));
    fireEvent.change(screen.getByLabelText("¿Por qué se quita el veto de Motel Venus?"), {
      target: { value: "Se resolvió con el gerente" },
    });
    await act(async () => {
      fireEvent.click(confirmar("¿Por qué se quita el veto de Motel Venus?", "Quitar veto"));
    });

    expect(cambiarVetoDeLugar).toHaveBeenCalledWith("l3", false, "Se resolvió con el gerente");
  });
});
