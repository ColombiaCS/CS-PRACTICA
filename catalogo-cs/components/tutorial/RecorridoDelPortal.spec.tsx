/** @jest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";

import RecorridoDelPortal from "./RecorridoDelPortal";
import type { PasoDelTutorial } from "./pasos";

const pasos: PasoDelTutorial[] = [
  { id: "uno", titulo: "Primero", texto: "Texto uno", esquema: "bienvenida" },
  { id: "dos", titulo: "Segundo", texto: "Texto dos", anclas: ["jefe-jornada"], esquema: "jornada" },
  { id: "tres", titulo: "Tercero", texto: "Texto tres", anclas: ["jefe-secciones"], esquema: "dinero" },
];

/** jsdom no calcula cajas: se le da una a mano al elemento que debe verse. */
function ancla(nombre: string, visible = true) {
  const elemento = document.createElement("button");
  elemento.setAttribute("data-tutorial", nombre);
  elemento.textContent = nombre;
  document.body.appendChild(elemento);
  if (visible) {
    elemento.getClientRects = () => [{}] as unknown as DOMRectList;
    elemento.getBoundingClientRect = () =>
      ({ top: 10, left: 10, width: 100, height: 40, right: 110, bottom: 50 }) as DOMRect;
  } else {
    elemento.getClientRects = () => [] as unknown as DOMRectList;
  }
  elemento.scrollIntoView = jest.fn();
  return elemento;
}

describe("RecorridoDelPortal", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("es un dialogo modal con titulo y descripcion, y el foco va al titulo", () => {
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    const dialogo = screen.getByRole("dialog");
    expect(dialogo.getAttribute("aria-modal")).toBe("true");
    const titulo = screen.getByRole("heading", { name: "Primero" });
    expect(dialogo.getAttribute("aria-labelledby")).toBe(titulo.id);
    expect(dialogo.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.activeElement).toBe(titulo);
  });

  it("navega con Siguiente y Anterior y anuncia Paso n de m", () => {
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    const marcador = () => screen.getByText(/^Paso \d de 3$/);
    expect(marcador().textContent).toBe("Paso 1 de 3");
    expect(marcador().getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByRole("button", { name: "Anterior" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(marcador().textContent).toBe("Paso 2 de 3");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Segundo" }));

    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    expect(marcador().textContent).toBe("Paso 1 de 3");
  });

  it("Terminar en el ultimo paso cierra como completado", () => {
    const onCerrar = jest.fn();
    render(<RecorridoDelPortal pasos={pasos} onCerrar={onCerrar} />);
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    fireEvent.click(screen.getByRole("button", { name: "Terminar" }));
    expect(onCerrar).toHaveBeenCalledWith("completado");
  });

  it("Omitir y Esc cierran como omitido; pulsar el fondo no hace nada", () => {
    const onCerrar = jest.fn();
    render(<RecorridoDelPortal pasos={pasos} onCerrar={onCerrar} />);

    const capa = document.querySelector("[data-tutorial-capa]") as HTMLElement;
    fireEvent.mouseDown(capa);
    fireEvent.click(capa);
    expect(onCerrar).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCerrar).toHaveBeenCalledWith("omitido");

    onCerrar.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /omitir/i }));
    expect(onCerrar).toHaveBeenCalledWith("omitido");
  });

  it("con ancla visible dibuja el foco y centra el elemento", () => {
    const boton = ancla("jefe-jornada");
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    expect(document.querySelector("[data-tutorial-foco]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    const foco = document.querySelector("[data-tutorial-foco]") as HTMLElement;
    expect(foco).not.toBeNull();
    expect(foco.getAttribute("aria-hidden")).toBe("true");
    expect(boton.scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: "center" }),
    );
  });

  it("un ancla ausente u oculta no rompe: el paso se muestra sin foco", () => {
    ancla("jefe-jornada", false);
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getByRole("heading", { name: "Segundo" })).toBeTruthy();
    expect(document.querySelector("[data-tutorial-foco]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getByRole("heading", { name: "Tercero" })).toBeTruthy();
  });

  it("entre anclas duplicadas elige la primera visible", () => {
    ancla("jefe-jornada", false);
    const visible = ancla("jefe-jornada", true);
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(visible.scrollIntoView).toHaveBeenCalled();
    expect(document.querySelector("[data-tutorial-foco]")).not.toBeNull();
  });

  it("los botones del recorrido miden al menos 44 px", () => {
    render(<RecorridoDelPortal pasos={pasos} onCerrar={jest.fn()} />);
    for (const boton of screen.getAllByRole("button")) {
      expect(boton.className).toMatch(/min-h-11/);
    }
  });
});
