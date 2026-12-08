/** @jest-environment jsdom */

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { toast } from "sonner";

import DetenerBusquedaChofer, {
  textoDeBusquedaDetenida,
} from "@/components/erp/detener-busqueda-chofer";

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

const OK = { success: true };

describe("DetenerBusquedaChofer mientras se busca", () => {
  it("pide confirmacion antes de detener y no manda nada al cancelar", () => {
    const onDetener = jest.fn().mockResolvedValue(OK);
    render(
      <DetenerBusquedaChofer
        viaje={{}}
        onDetener={onDetener}
        onReanudar={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Detener búsqueda/ }));
    expect(screen.getByText(/no se cancelan/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onDetener).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Detener búsqueda/ }),
    ).toBeDefined();
  });

  it("detiene sin motivo cuando no se escribe ninguno", async () => {
    const onDetener = jest.fn().mockResolvedValue(OK);
    render(
      <DetenerBusquedaChofer
        viaje={{}}
        onDetener={onDetener}
        onReanudar={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Detener búsqueda/ }));
    fireEvent.click(screen.getByRole("button", { name: "Detener" }));

    await waitFor(() => expect(onDetener).toHaveBeenCalledWith(undefined));
    expect(toast.success).toHaveBeenCalledWith("Búsqueda detenida");
  });

  it("manda el motivo recortado", async () => {
    const onDetener = jest.fn().mockResolvedValue(OK);
    render(
      <DetenerBusquedaChofer
        viaje={{}}
        onDetener={onDetener}
        onReanudar={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Detener búsqueda/ }));
    fireEvent.change(screen.getByLabelText(/Motivo/), {
      target: { value: "  cliente cambio de plan  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Detener" }));

    await waitFor(() =>
      expect(onDetener).toHaveBeenCalledWith("cliente cambio de plan"),
    );
  });

  it("muestra el error del servidor y deja la confirmacion abierta", async () => {
    const onDetener = jest
      .fn()
      .mockResolvedValue({ success: false, error: "Un chofer ya aceptó" });
    render(
      <DetenerBusquedaChofer
        viaje={{}}
        onDetener={onDetener}
        onReanudar={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Detener búsqueda/ }));
    fireEvent.click(screen.getByRole("button", { name: "Detener" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Un chofer ya aceptó"),
    );
    expect(screen.getByRole("button", { name: "Detener" })).toBeDefined();
  });
});

describe("DetenerBusquedaChofer con la busqueda detenida", () => {
  const detenido = {
    repartoDetenidoAt: "2026-12-07T20:05:00.000Z",
    repartoDetenidoPorNombre: "Ana Jefa",
    repartoDetenidoMotivo: "Cliente en espera",
  };

  it("explica quien y cuando, sin dejar el viaje en un limbo", () => {
    render(
      <DetenerBusquedaChofer
        viaje={detenido}
        onDetener={jest.fn()}
        onReanudar={jest.fn()}
        onUber={jest.fn()}
      />,
    );

    // 20:05 UTC son las 14:05 en Ciudad de Mexico (UTC-6).
    expect(
      screen.getByText("Búsqueda detenida por Ana Jefa a las 14:05"),
    ).toBeDefined();
    expect(screen.getByText(/Cliente en espera/)).toBeDefined();
    expect(
      screen.queryByRole("button", { name: /Detener búsqueda/ }),
    ).toBeNull();
  });

  it("Volver a buscar reanuda", async () => {
    const onReanudar = jest.fn().mockResolvedValue(OK);
    render(
      <DetenerBusquedaChofer
        viaje={detenido}
        onDetener={jest.fn()}
        onReanudar={onReanudar}
        onUber={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Volver a buscar/ }));

    await waitFor(() => expect(onReanudar).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("Buscando chofer de nuevo");
  });

  it("Cambiar a Uber solo aparece si hay accion para ello", () => {
    const { rerender } = render(
      <DetenerBusquedaChofer
        viaje={detenido}
        onDetener={jest.fn()}
        onReanudar={jest.fn()}
        onUber={jest.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Cambiar a Uber" }),
    ).toBeDefined();

    rerender(
      <DetenerBusquedaChofer
        viaje={detenido}
        onDetener={jest.fn()}
        onReanudar={jest.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Cambiar a Uber" })).toBeNull();
  });

  it("Cambiar a Uber llama a la accion", () => {
    const onUber = jest.fn();
    render(
      <DetenerBusquedaChofer
        viaje={detenido}
        onDetener={jest.fn()}
        onReanudar={jest.fn()}
        onUber={onUber}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cambiar a Uber" }));
    expect(onUber).toHaveBeenCalledTimes(1);
  });
});

describe("textoDeBusquedaDetenida", () => {
  it("no inventa lo que no se guardo", () => {
    expect(textoDeBusquedaDetenida({ repartoDetenidoAt: null })).toBe(
      "Búsqueda detenida",
    );
    expect(textoDeBusquedaDetenida({ repartoDetenidoPorNombre: "Luis" })).toBe(
      "Búsqueda detenida por Luis",
    );
  });
});
