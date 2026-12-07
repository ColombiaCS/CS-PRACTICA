/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";

import {
  CONTROL_INTERNO,
  ENLACE_ESTIRADO,
  FILA_CLICABLE,
  PersonCell,
  RecordLink,
} from "@/components/erp/primitives";

describe("enlace estirado", () => {
  it("RecordLink stretched cubre el contenedor y sin stretched queda por encima", () => {
    render(
      <ul>
        <li className={FILA_CLICABLE}>
          <RecordLink href="/admin/services/1" stretched>
            Servicio
          </RecordLink>
          <RecordLink href="/admin/modelos/2">Modelo</RecordLink>
          <button type="button" className={CONTROL_INTERNO}>
            Accion
          </button>
        </li>
      </ul>,
    );

    const estirado = screen.getByRole("link", { name: "Servicio" });
    expect(estirado.className).toContain("after:absolute");
    expect(estirado.className).toContain("after:inset-0");
    expect(estirado.className).not.toContain("z-10");

    const interno = screen.getByRole("link", { name: "Modelo" });
    expect(interno.className).toContain("z-10");
    expect(interno.className).not.toContain("after:absolute");

    expect(screen.getByRole("button", { name: "Accion" }).className).toContain(
      "z-10",
    );
    expect(ENLACE_ESTIRADO).toContain("after:inset-0");
  });

  it("PersonCell enmarcada es su propio contenedor clicable", () => {
    const { container } = render(
      <PersonCell name="Camila" href="/admin/modelos/9" enmarcada />,
    );

    expect((container.firstChild as HTMLElement).className).toContain(
      "relative",
    );
    expect(screen.getByRole("link", { name: "Camila" }).className).toContain(
      "after:absolute",
    );
  });

  it("PersonCell sin href no crea enlace", () => {
    render(<PersonCell name="Sin ficha" enmarcada />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
