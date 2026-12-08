/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SeccionDeBajas from "./seccion-de-bajas";

function detalles(contenedor: HTMLElement) {
  return contenedor.querySelector("details") as HTMLDetailsElement;
}

describe("SeccionDeBajas", () => {
  it("no pinta nada si no hay bajas", () => {
    const { container } = render(
      <SeccionDeBajas cantidad={0}>
        <p>contenido</p>
      </SeccionDeBajas>,
    );
    expect(container.firstChild).toBeNull();
  });

  it("arranca cerrada y muestra el titulo con la cantidad", () => {
    const { container } = render(
      <SeccionDeBajas cantidad={3}>
        <p>contenido</p>
      </SeccionDeBajas>,
    );
    expect(screen.getByText("Dados de baja (3)")).toBeTruthy();
    expect(detalles(container).open).toBe(false);
  });

  it("se abre al pulsar el resumen y conserva el contenido", async () => {
    const { container } = render(
      <SeccionDeBajas cantidad={1}>
        <button type="button">Reactivar</button>
      </SeccionDeBajas>,
    );
    fireEvent.click(screen.getByText("Dados de baja (1)"));
    await waitFor(() => expect(detalles(container).open).toBe(true));
    expect(screen.getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });

  it("se abre sola cuando se lo piden", async () => {
    const { container, rerender } = render(
      <SeccionDeBajas cantidad={1}>
        <p>contenido</p>
      </SeccionDeBajas>,
    );
    expect(detalles(container).open).toBe(false);
    rerender(
      <SeccionDeBajas cantidad={1} abrirAutomaticamente>
        <p>contenido</p>
      </SeccionDeBajas>,
    );
    await waitFor(() => expect(detalles(container).open).toBe(true));
  });
});
