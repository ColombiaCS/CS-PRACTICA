/** @jest-environment jsdom */

import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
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
