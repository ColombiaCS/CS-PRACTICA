/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from "@testing-library/react";
import JefesDashboard from "./JefesDashboard";

jest.mock("@/lib/actions/jefes", () => ({
  getJefesAction: jest.fn(),
  createJefeAction: jest.fn(),
  updateJefeAction: jest.fn(),
}));
jest.mock("@/lib/actions/baja-de-personas", () => ({
  quitarPersonaAction: jest.fn(),
  reactivarPersonaAction: jest.fn(),
}));
jest.mock("@/components/cuenta/RestablecerContrasena", () => () => null);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const jefes = [
  { id: "j1", email: "ana@x.com", nombre: "Ana", apellido: "Gil", rol: "jefe" as const },
  {
    id: "j2",
    email: "luis@x.com",
    nombre: "Luis",
    apellido: "Paz",
    rol: "jefe" as const,
    dadoDeBajaAt: "2026-11-01T10:00:00.000Z",
    dadoDeBajaMotivo: "Renuncio",
  },
];

describe("Bajas en el dashboard de jefes", () => {
  it("separa las bajas en un apartado cerrado con sus acciones", () => {
    const { container } = render(<JefesDashboard initialJefes={jefes} />);
    const apartado = container.querySelector("details") as HTMLDetailsElement;
    expect(screen.getByText("Dados de baja (1)")).toBeTruthy();
    expect(apartado.open).toBe(false);
    expect(apartado.textContent).toContain("Luis");
    expect(apartado.textContent).not.toContain("Ana");
    expect(within(apartado).getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });

  it("abre el apartado si la busqueda solo coincide con una baja", () => {
    const { container } = render(<JefesDashboard initialJefes={jefes} />);
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nombre/), {
      target: { value: "luis" },
    });
    expect((container.querySelector("details") as HTMLDetailsElement).open).toBe(
      true,
    );
  });
});
