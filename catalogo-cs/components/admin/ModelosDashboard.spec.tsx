/** @jest-environment jsdom */

import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ModelosDashboard from "./ModelosDashboard";
import type { Modelo } from "@/types";

/*
 * ModelModal guarda el formulario con useState a partir de la modelo que
 * recibe, y solo la lee al montarse. Este doble reproduce esa propiedad: si el
 * dashboard no remonta el modal al cambiar de modelo, el campo conserva el
 * valor de la primera aunque el titulo ya sea el de la segunda.
 */
jest.mock("./ModelModal", () => ({
  __esModule: true,
  default: function ModelModalDoble({ modelo }: { modelo: Modelo | null }) {
    const [nombreArtistico] = useState(modelo?.nombreArtistico ?? "");
    return (
      <div>
        <h2>{`Editar Modelo: ${modelo?.nombre}`}</h2>
        <input aria-label="Nombre artistico" defaultValue={nombreArtistico} />
      </div>
    );
  },
}));
jest.mock("@/lib/actions/modelos", () => ({
  getModelosAction: jest.fn(),
  createModeloAction: jest.fn(),
  updateModeloAction: jest.fn(),
}));
jest.mock("@/lib/actions/baja-de-personas", () => ({
  quitarPersonaAction: jest.fn(),
  reactivarPersonaAction: jest.fn(),
}));
jest.mock("@/components/cuenta/RestablecerContrasena", () => () => null);
jest.mock("./evaluations/evaluation-history-sheet", () => () => null);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("next/image", () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

function modelo(id: string, nombre: string): Modelo {
  return {
    _id: id,
    nombre,
    nombreReal: `Real ${nombre}`,
    nombreArtistico: nombre,
    descripcion: "",
    fotoPrincipal: "",
    fotos: [],
    linkX: "",
    contactLabel: "",
    disponible: true,
    precioBaseHora: 1000,
    extras: [],
  };
}

describe("Bajas en el dashboard de modelos", () => {
  const baja: Modelo = {
    ...modelo("m3", "Dora"),
    dadoDeBajaAt: "2026-11-01T10:00:00.000Z",
    dadoDeBajaMotivo: "Se fue de la agencia",
  };
  const oculta: Modelo = { ...modelo("m4", "Olga"), catalogoActivo: false };

  const montar = () =>
    render(
      <ModelosDashboard
        initialModelos={[modelo("m1", "Camila"), oculta, baja]}
        initialJefes={[]}
        initialApartments={[]}
      />,
    );

  it("separa las bajas de las inactivas y no las cuenta como activas", () => {
    const { container } = montar();
    expect(screen.getByText("Modelos Activas (1)")).toBeTruthy();
    expect(screen.getByText("Modelos Inactivas / Ocultas (1)")).toBeTruthy();
    expect(screen.getByText("Dados de baja (1)")).toBeTruthy();
    const apartado = container.querySelector("details") as HTMLDetailsElement;
    expect(apartado.open).toBe(false);
    expect(apartado.textContent).toContain("Dora");
    expect(apartado.textContent).not.toContain("Olga");
  });

  it("abre el apartado si la busqueda solo coincide con una baja", async () => {
    const { container } = montar();
    fireEvent.change(screen.getByPlaceholderText("Buscar por nombre..."), {
      target: { value: "Dora" },
    });
    await waitFor(() =>
      expect((container.querySelector("details") as HTMLDetailsElement).open).toBe(
        true,
      ),
    );
  });

  it("no pinta el apartado cuando no hay bajas", () => {
    const { container } = render(
      <ModelosDashboard
        initialModelos={[modelo("m1", "Camila")]}
        initialJefes={[]}
        initialApartments={[]}
      />,
    );
    expect(container.querySelector("details")).toBeNull();
  });
});

describe("Edicion de modelo en el dashboard del admin", () => {
  it("muestra los campos de la modelo elegida al abrir dos seguidas", () => {
    render(
      <ModelosDashboard
        initialModelos={[modelo("m1", "Camila"), modelo("m2", "Valentina")]}
        initialJefes={[]}
        initialApartments={[]}
      />,
    );

    const botonesEditar = screen.getAllByRole("button", { name: "Editar" });
    fireEvent.click(botonesEditar[0]);
    fireEvent.click(botonesEditar[1]);

    expect(
      screen.getByRole("heading", { name: "Editar Modelo: Valentina" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Nombre artistico") as HTMLInputElement).value,
    ).toBe("Valentina");
  });
});
