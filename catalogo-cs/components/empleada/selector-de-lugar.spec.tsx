/** @jest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import SelectorDeLugar, { type LugarElegible } from "@/components/empleada/selector-de-lugar";

const LUGARES: LugarElegible[] = [
  { id: "a", name: "Motel Venus", address: "Av. Constituyentes 1", transportCharge: 90 },
  { id: "b", name: "Motel Ángeles", address: null, transportCharge: 0 },
];

describe("selector de moteles", () => {
  afterEach(cleanup);

  it("lista los lugares con su cargo de transporte cuando lo hay", () => {
    render(<SelectorDeLugar lugares={LUGARES} valor={null} onChange={jest.fn()} />);
    expect(screen.getByText("Motel Venus")).toBeTruthy();
    expect(screen.getByText(/Transporte/).textContent).toContain("90");
    expect(screen.getAllByText(/Transporte/)).toHaveLength(1);
  });

  it("el buscador filtra sin importar acentos ni mayusculas", () => {
    render(<SelectorDeLugar lugares={LUGARES} valor={null} onChange={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Buscar motel de la lista"), {
      target: { value: "angeles" },
    });
    expect(screen.queryByText("Motel Venus")).toBeNull();
    expect(screen.getByText("Motel Ángeles")).toBeTruthy();
  });

  it("sin coincidencias manda a escribir la ubicacion", () => {
    render(<SelectorDeLugar lugares={LUGARES} valor={null} onChange={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("Buscar motel de la lista"), {
      target: { value: "zzz" },
    });
    expect(screen.getByText(/Escribe la ubicación abajo/)).toBeTruthy();
  });

  it("tocar un lugar lo elige y tocarlo otra vez lo quita", () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <SelectorDeLugar lugares={LUGARES} valor={null} onChange={onChange} />,
    );
    fireEvent.click(screen.getByText("Motel Venus"));
    expect(onChange).toHaveBeenLastCalledWith("a");

    rerender(<SelectorDeLugar lugares={LUGARES} valor="a" onChange={onChange} />);
    expect(screen.getByText("Motel Venus").closest("button")?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByText("Motel Venus"));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("sin lugares registrados no pinta nada", () => {
    const { container } = render(
      <SelectorDeLugar lugares={[]} valor={null} onChange={jest.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
