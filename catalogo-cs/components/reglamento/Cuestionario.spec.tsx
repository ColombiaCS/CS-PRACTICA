/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";

import Cuestionario from "./Cuestionario";

jest.mock("@/lib/actions/reglamento", () => ({
  empezarCuestionario: jest.fn(),
  responderPregunta: jest.fn(),
}));

import { empezarCuestionario } from "@/lib/actions/reglamento";

const PREGUNTA = {
  id: "p2",
  numero: 2,
  total: 5,
  texto: "Cuanto tiempo antes confirmas una cita",
  opciones: [
    { id: "o1", texto: "Treinta minutos" },
    { id: "o2", texto: "Una hora" },
  ],
};

function cuestionario(estado: "in_progress" | "pending" | "completed") {
  return {
    estado,
    esRenovacion: false,
    intentos: estado === "pending" ? 0 : 1,
    mejorPuntaje: 0,
    aprobadoEn: null,
    pregunta: estado === "in_progress" ? PREGUNTA : null,
  };
}

describe("Cuestionario: intento a medias (REGL-04)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("avisa del intento a medias antes de mostrar la pregunta", () => {
    render(
      <Cuestionario cuestionario={cuestionario("in_progress")} puntajeMinimo={80} />,
    );

    expect(screen.getByText("Tienes un intento a medias.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy();
    // La pregunta no aparece hasta que la persona decide continuar.
    expect(screen.queryByText(/Pregunta 2 de 5/)).toBeNull();
  });

  it("Continuar retoma la pregunta pendiente sin pedirla de nuevo", () => {
    render(
      <Cuestionario cuestionario={cuestionario("in_progress")} puntajeMinimo={80} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(screen.getByText("Pregunta 2 de 5")).toBeTruthy();
    expect(screen.getByText("Una hora")).toBeTruthy();
    expect(empezarCuestionario).not.toHaveBeenCalled();
  });

  it("sin intento previo no muestra el aviso", () => {
    render(
      <Cuestionario cuestionario={cuestionario("pending")} puntajeMinimo={80} />,
    );

    expect(screen.queryByText("Tienes un intento a medias.")).toBeNull();
    expect(screen.getByRole("button", { name: "Empezar cuestionario" })).toBeTruthy();
  });
});
