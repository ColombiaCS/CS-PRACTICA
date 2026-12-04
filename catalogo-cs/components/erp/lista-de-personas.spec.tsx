/** @jest-environment jsdom */

import { render, screen, within } from "@testing-library/react";
import ListaDePersonas, { type ColumnaDePersona } from "./lista-de-personas";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

interface Fila {
  id: string;
  nombre: string;
  saldo: number;
}

const filas: Fila[] = [
  { id: "a", nombre: "Ana", saldo: 600 },
  { id: "b", nombre: "Bea", saldo: -250 },
];

const columnas: ColumnaDePersona<Fila>[] = [
  { clave: "nombre", titulo: "Persona", celda: (fila) => fila.nombre },
  { clave: "saldo", titulo: "Saldo", numeric: true, celda: (fila) => String(fila.saldo), pie: "350" },
];

function pintar(extra: Partial<React.ComponentProps<typeof ListaDePersonas<Fila>>> = {}) {
  return render(
    <ListaDePersonas<Fila>
      filas={filas}
      idDe={(fila) => fila.id}
      columnas={columnas}
      tituloDelPie="2 personas"
      vacio="Nadie"
      tarjeta={(fila) => ({
        href: `/ficha/${fila.id}`,
        nombre: fila.nombre,
        principal: { etiqueta: "Saldo", valor: String(fila.saldo), negativo: fila.saldo < 0 },
        cifras: [{ etiqueta: "Otra", valor: "1" }],
      })}
      {...extra}
    />,
  );
}

describe("ListaDePersonas", () => {
  it("pinta una tarjeta por persona para movil y la tabla para escritorio", () => {
    const { container } = pintar();
    const tarjetas = container.querySelector("ul")!;
    expect(tarjetas.className).toContain("md:hidden");
    expect(within(tarjetas).getAllByRole("link")).toHaveLength(2);
    expect(within(tarjetas).getByRole("link", { name: /Ana/ }).getAttribute("href")).toBe("/ficha/a");

    const tabla = container.querySelector("table")!;
    expect(tabla.parentElement!.parentElement!.className).toContain("md:block");
    expect(within(tabla).getAllByRole("row")).toHaveLength(4); // cabecera, 2 filas y pie
  });

  it("el pie sale tanto en la tabla como en el resumen de movil", () => {
    pintar();
    expect(screen.getAllByText("2 personas")).toHaveLength(2);
    expect(screen.getAllByText("350")).toHaveLength(2);
  });

  it("el saldo en contra se pinta en rojo en la tarjeta", () => {
    const { container } = pintar();
    const tarjetas = within(container.querySelector("ul")!);
    expect(tarjetas.getByText("-250").className).toContain("text-red-400");
    expect(tarjetas.getByText("600").className).not.toContain("text-red-400");
  });

  it("puede pedir la tabla desde lg cuando tiene demasiadas columnas", () => {
    const { container } = pintar({ desde: "lg" });
    expect(container.querySelector("ul")!.className).toContain("lg:hidden");
    expect(container.querySelector("table")!.parentElement!.parentElement!.className).toContain("lg:block");
  });

  it("sin filas dice por que en vez de pintar una tabla vacia", () => {
    const { container } = pintar({ filas: [] });
    expect(screen.getByText("Nadie")).toBeTruthy();
    expect(container.querySelector("table")).toBeNull();
  });
});
