/** @jest-environment jsdom */

import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { toast } from "sonner";

import ServiciosPorAceptar from "@/components/erp/servicios-por-aceptar";
import { decideServiceAction } from "@/lib/data/services";
import type { ServicioPorAceptar } from "@/lib/por-aceptar";

const refresh = jest.fn();
let alEvento: (evento: { type?: string }) => void = () => undefined;

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/data/services", () => ({
  decideServiceAction: jest.fn(),
}));
jest.mock("@/hooks/useJefeRealtime", () => ({
  useJefeRealtime: ({
    onEvent,
  }: {
    onEvent: (evento: { type?: string }) => void;
  }) => {
    alEvento = onEvent;
  },
}));

const AHORA = new Date("2026-12-07T20:30:00.000Z").getTime();

function servicio(extra: Partial<ServicioPorAceptar> = {}): ServicioPorAceptar {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    serviceType: "individual",
    createdAt: "2026-12-07T20:28:00.000Z",
    cliente: { id: "c1", nombre: "Carlos Ruiz" },
    empleada: { id: "e1", nombreArtistico: "Camila" },
    duracionPactadaHoras: "2",
    tipoAgenda: "inmediato",
    totalFinal: "3500",
    metodoPago: "transferencia",
    locationNameSnapshot: "Motel Central",
    ...extra,
  };
}

function pintar(servicios: ServicioPorAceptar[], manuales = 0) {
  return render(
    <ServiciosPorAceptar
      servicios={servicios}
      solicitudesManuales={manuales}
      ahoraInicial={AHORA}
    />,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(decideServiceAction).mockResolvedValue({ success: true, data: undefined });
  document.title = "Centro de Mando";
});
afterEach(cleanup);

describe("ServiciosPorAceptar", () => {
  it("no ocupa espacio cuando no hay nada", () => {
    const { container } = pintar([]);
    expect(container.firstChild).toBeNull();
  });

  it("muestra lo esencial para decidir en la tarjeta", () => {
    pintar([servicio()]);

    expect(screen.getByRole("heading", { name: "Carlos Ruiz" })).toBeDefined();
    expect(screen.getByText("con Camila")).toBeDefined();
    expect(screen.getByText("Motel Central")).toBeDefined();
    expect(screen.getByText("2 horas")).toBeDefined();
    expect(screen.getByText("Transferencia")).toBeDefined();
    expect(screen.getByText(/Inmediato, pedido a las 14:28/)).toBeDefined();
    expect(screen.getByText(/Espera 2 min/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Aceptar" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeDefined();
  });

  it("ordena por antiguedad, el que mas espera primero, y sube la urgencia", () => {
    pintar([
      servicio({
        id: "00000000-0000-4000-8000-00000000000b",
        createdAt: "2026-12-07T20:25:00.000Z",
        cliente: { id: "c2", nombre: "Reciente" },
      }),
      servicio({
        id: "00000000-0000-4000-8000-00000000000a",
        createdAt: "2026-12-07T20:00:00.000Z",
        cliente: { id: "c3", nombre: "Antiguo" },
      }),
    ]);

    const titulos = screen
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(titulos).toEqual(["Antiguo", "Reciente"]);
    expect(screen.getByText(/Espera 30 min · Urgente/)).toBeDefined();
    expect(screen.getByText(/Espera 5 min · Lleva un rato/)).toBeDefined();
  });

  it("la tarjeta entera lleva al expediente por un enlace estirado", () => {
    pintar([servicio()]);

    const enlace = screen.getByRole("link", { name: "Carlos Ruiz" });
    expect(enlace.getAttribute("href")).toBe(
      "/admin/services/aaaaaaaa-0000-4000-8000-000000000001",
    );
    expect(enlace.className).toContain("after:absolute");
    // Los botones quedan por encima de la capa para no disparar la navegacion.
    const contenedor = screen.getByRole("button", { name: "Aceptar" })
      .parentElement?.parentElement;
    expect(contenedor?.className).toContain("z-10");
  });

  it("Aceptar llama a la accion del servidor y avisa", async () => {
    pintar([servicio()]);

    fireEvent.click(screen.getByRole("button", { name: "Aceptar" }));

    await waitFor(() =>
      expect(decideServiceAction).toHaveBeenCalledWith(
        "aaaaaaaa-0000-4000-8000-000000000001",
        "aceptar",
        "chofer",
        undefined,
        false,
      ),
    );
    expect(toast.success).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    // La tarjeta resuelta se va sin esperar a la recarga.
    await waitFor(() => expect(screen.queryByText("Carlos Ruiz")).toBeNull());
  });

  it("Rechazar pide confirmacion antes de mandar nada", async () => {
    pintar([servicio()]);

    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    expect(decideServiceAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(screen.getByRole("button", { name: "Aceptar" })).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, rechazar" }));

    await waitFor(() =>
      expect(decideServiceAction).toHaveBeenCalledWith(
        "aaaaaaaa-0000-4000-8000-000000000001",
        "rechazar",
        "chofer",
        undefined,
        false,
      ),
    );
  });

  it("un error del servidor deja la tarjeta y lo muestra", async () => {
    jest
      .mocked(decideServiceAction)
      .mockResolvedValue({ success: false, error: "Ya no está pendiente" });
    pintar([servicio()]);

    fireEvent.click(screen.getByRole("button", { name: "Aceptar" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Ya no está pendiente"),
    );
    expect(screen.getByText("Carlos Ruiz")).toBeDefined();
  });

  describe("ubicacion cerca de un lugar vetado", () => {
    const vetado = {
      cercaDeVetadoNombre: "Motel Vetado",
      cercaDeVetadoDistanciaM: 60,
      cercaDeVetadoAprobadoAt: null,
      cobradoComoLugarNombre: "Motel Central",
      cobradoComoDistanciaM: 40,
    };

    it("muestra la advertencia y el cobro, y no deja aceptar sin la casilla", async () => {
      pintar([servicio(vetado)]);

      expect(screen.getByText(/Cobrado como: Motel Central/)).toBeDefined();
      expect(screen.getByRole("alert").textContent).toContain("Motel Vetado");
      const aceptar = screen.getByRole("button", { name: "Aceptar" });
      expect((aceptar as HTMLButtonElement).disabled).toBe(true);

      fireEvent.click(screen.getByRole("checkbox"));
      expect((aceptar as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(aceptar);

      await waitFor(() =>
        expect(decideServiceAction).toHaveBeenCalledWith(
          expect.any(String),
          "aceptar",
          "chofer",
          undefined,
          true,
        ),
      );
    });

    it("rechazar no exige la casilla", () => {
      pintar([servicio(vetado)]);
      expect(
        (screen.getByRole("button", { name: "Rechazar" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);
    });
  });

  it("un servicio grupal no se acepta desde aqui: solo se abre", () => {
    pintar([servicio({ serviceType: "grupal" })]);

    expect(screen.getByText(/se inician desde su organizador/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Aceptar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Carlos Ruiz" })).toBeDefined();
  });

  it("programado muestra la fecha; tiempo abierto no inventa horas", () => {
    pintar([
      servicio({
        tipoAgenda: "programado",
        fechaProgramada: "2026-12-08T02:00:00.000Z",
        duracionIndefinida: true,
      }),
    ]);

    expect(screen.getByText(/Programado para .*20:00/)).toBeDefined();
    expect(screen.getByText("Tiempo abierto")).toBeDefined();
  });

  it("cuenta en el titulo de la pagina y lo restaura al quedar vacio", () => {
    const { rerender } = pintar([servicio()]);
    expect(document.title).toBe("(1) Centro de Mando");

    rerender(
      <ServiciosPorAceptar
        servicios={[]}
        solicitudesManuales={0}
        ahoraInicial={AHORA}
      />,
    );
    expect(document.title).toBe("Centro de Mando");
  });

  it("refresca en vivo solo con eventos que cambian la lista", () => {
    jest.useFakeTimers();
    try {
      pintar([servicio()]);

      act(() => alEvento({ type: "heartbeat" }));
      act(() => jest.advanceTimersByTime(1000));
      expect(refresh).not.toHaveBeenCalled();

      act(() => alEvento({ type: "service_requested" }));
      act(() => alEvento({ type: "new_service" }));
      act(() => jest.advanceTimersByTime(1000));
      // Dos eventos seguidos piden la pantalla una sola vez.
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("sin servicios pero con solicitudes manuales deja solo el aviso de una linea", () => {
    pintar([], 2);

    const enlace = screen.getByRole("link", {
      name: "2 solicitudes de servicio manual esperan aprobación",
    });
    expect(enlace.getAttribute("href")).toBe("/admin/servicios-manuales");
    expect(screen.queryByText("Servicios por aceptar")).toBeNull();
  });

  it("anuncia cuantos esperan", () => {
    pintar([
      servicio(),
      servicio({ id: "bbbbbbbb-0000-4000-8000-000000000002" }),
    ]);

    expect(
      within(screen.getByRole("status")).getByText("2 esperando"),
    ).toBeDefined();
  });
});
