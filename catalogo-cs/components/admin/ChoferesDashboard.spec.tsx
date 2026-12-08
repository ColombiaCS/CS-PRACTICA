/** @jest-environment jsdom */

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ChoferesDashboard from "./ChoferesDashboard";

const reactivar = jest.fn();

jest.mock("@/lib/actions/choferes", () => ({
  getChoferesAction: jest.fn(),
  createChoferAction: jest.fn(),
  setChoferDisponibilidadAction: jest.fn(),
  updateChoferAction: jest.fn(),
}));
jest.mock("@/lib/actions/baja-de-personas", () => ({
  quitarPersonaAction: jest.fn(),
  reactivarPersonaAction: (...args: unknown[]) => reactivar(...args),
}));
jest.mock("@/components/cuenta/RestablecerContrasena", () => () => null);
jest.mock("@/components/admin/driver-shifts-panel", () => () => null);
jest.mock("@/components/drivers/ubicacion-badge", () => () => null);
jest.mock("./evaluations/evaluation-history-sheet", () => () => null);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

function chofer(id: string, nombre: string, baja = false) {
  return {
    id,
    nombre,
    telefono: "+52 55 1111 2222",
    email: `${nombre.toLowerCase()}@x.com`,
    usuarioId: `u-${id}`,
    disponible: false,
    dadoDeBajaAt: baja ? "2026-11-01T10:00:00.000Z" : null,
    dadoDeBajaMotivo: baja ? "Renuncio" : null,
  };
}

const montar = () =>
  render(
    <ChoferesDashboard
      initialChoferes={[chofer("c1", "Beto"), chofer("c2", "Carlos", true)]}
    />,
  );

describe("Bajas en el dashboard de choferes", () => {
  beforeEach(() => reactivar.mockReset());

  it("deja las bajas solo en el apartado plegable, cerrado al cargar", () => {
    const { container } = montar();
    const apartado = container.querySelector("details") as HTMLDetailsElement;
    expect(screen.getByText("Dados de baja (1)")).toBeTruthy();
    expect(apartado.open).toBe(false);
    expect(apartado.textContent).toContain("Carlos");
    expect(apartado.textContent).not.toContain("Beto");
    expect(within(apartado).getByText(/Dada de baja/)).toBeTruthy();
  });

  it("abre el apartado si la busqueda solo coincide con una baja", () => {
    const { container } = montar();
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nombre/), {
      target: { value: "Carlos" },
    });
    expect((container.querySelector("details") as HTMLDetailsElement).open).toBe(
      true,
    );
  });

  it("al reactivar, la fila pasa a la lista principal sin recargar", async () => {
    reactivar.mockResolvedValue({
      ok: true,
      resultado: "reactivada",
      mensaje: "Carlos reactivado",
    });
    const { container } = montar();
    const apartado = container.querySelector("details") as HTMLElement;
    fireEvent.click(within(apartado).getByRole("button", { name: "Reactivar" }));
    const dialogo = within(screen.getByRole("dialog"));
    fireEvent.change(dialogo.getByRole("textbox"), {
      target: { value: "Vuelve a la agencia" },
    });
    await act(async () => {
      fireEvent.click(dialogo.getByRole("button", { name: "Reactivar" }));
    });
    expect(container.querySelector("details")).toBeNull();
    expect(screen.getByText("Carlos")).toBeTruthy();
  });
});
