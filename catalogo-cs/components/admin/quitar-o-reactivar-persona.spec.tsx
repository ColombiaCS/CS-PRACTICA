/** @jest-environment jsdom */

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import QuitarOReactivarPersona from "./quitar-o-reactivar-persona";
import EstadoDeBaja from "./estado-de-baja";
import BandaDeBaja from "./banda-de-baja";

const quitar = jest.fn();
const reactivar = jest.fn();

jest.mock("@/lib/actions/baja-de-personas", () => ({
  quitarPersonaAction: (...args: unknown[]) => quitar(...args),
  reactivarPersonaAction: (...args: unknown[]) => reactivar(...args),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));

beforeEach(() => {
  quitar.mockReset();
  reactivar.mockReset();
});

async function confirmarConMotivo(motivo: string, etiqueta: string) {
  const dialogo = within(screen.getByRole("dialog"));
  fireEvent.change(dialogo.getByRole("textbox"), { target: { value: motivo } });
  await act(async () => {
    fireEvent.click(dialogo.getByRole("button", { name: etiqueta }));
  });
}

describe("QuitarOReactivarPersona", () => {
  it("pide motivo de al menos 10 caracteres antes de llamar al backend", async () => {
    render(
      <QuitarOReactivarPersona tipo="chofer" id="c1" nombre="Beto" onResultado={jest.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    await confirmarConMotivo("corto", "Continuar");

    expect(quitar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("al menos 10");
  });

  it("al eliminar avisa con el resultado del backend y cierra el dialogo", async () => {
    quitar.mockResolvedValue({ ok: true, resultado: "baja", mensaje: "Beto se dio de baja" });
    const onResultado = jest.fn();
    render(
      <QuitarOReactivarPersona tipo="chofer" id="c1" nombre="Beto" onResultado={onResultado} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    await confirmarConMotivo("Dejó de trabajar con la agencia", "Continuar");

    expect(quitar).toHaveBeenCalledWith("chofer", "c1", "Dejó de trabajar con la agencia");
    expect(onResultado).toHaveBeenCalledWith({
      ok: true,
      resultado: "baja",
      mensaje: "Beto se dio de baja",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("si hay trabajo abierto muestra el mensaje y deja el dialogo abierto", async () => {
    quitar.mockResolvedValue({
      ok: false,
      error: "No se puede dar de baja a Beto todavía: tiene 1 viaje activo",
    });
    const onResultado = jest.fn();
    render(
      <QuitarOReactivarPersona tipo="chofer" id="c1" nombre="Beto" onResultado={onResultado} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    await confirmarConMotivo("Dejó de trabajar con la agencia", "Continuar");

    expect(onResultado).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/tiene 1 viaje activo/)).toBeTruthy();
  });

  it("con baja vigente ofrece reactivar y usa la accion de reactivar", async () => {
    reactivar.mockResolvedValue({ ok: true, resultado: "reactivada", mensaje: "Reactivada" });
    const onResultado = jest.fn();
    render(
      <QuitarOReactivarPersona
        tipo="empleada"
        id="e1"
        nombre="Ana"
        dadoDeBajaAt="2026-12-01T10:00:00Z"
        onResultado={onResultado}
      />,
    );
    expect(screen.queryByRole("button", { name: "Eliminar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reactivar" }));

    await confirmarConMotivo("Regresó a la agencia", "Reactivar");

    expect(reactivar).toHaveBeenCalledWith("empleada", "e1", "Regresó a la agencia");
    expect(quitar).not.toHaveBeenCalled();
    expect(onResultado).toHaveBeenCalled();
  });

  it("el dialogo explica la baja sin hablar de claves foraneas", () => {
    render(
      <QuitarOReactivarPersona tipo="usuario" id="u1" nombre="Luis" onResultado={jest.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    const texto = screen.getByRole("dialog").textContent ?? "";
    expect(texto).toMatch(/se da de baja/);
    expect(texto).not.toMatch(/foreign|foránea|constraint/i);
  });
});

describe("EstadoDeBaja", () => {
  it("no pinta nada si no esta de baja", () => {
    const { container } = render(<EstadoDeBaja dadoDeBajaAt={null} />);
    expect(container.textContent).toBe("");
  });

  it("muestra 'Dada de baja' con la fecha", () => {
    render(<EstadoDeBaja dadoDeBajaAt="2026-12-01T18:00:00Z" />);
    expect(screen.getByText(/Dada de baja · /)).toBeTruthy();
    expect(screen.getByText(/2026/)).toBeTruthy();
  });
});

describe("BandaDeBaja", () => {
  const props = {
    tipo: "empleada" as const,
    id: "e1",
    nombre: "Ana",
    dadoDeBajaAt: "2026-12-01T18:00:00Z",
    dadoDeBajaMotivo: "Dejó la agencia",
  };

  it("el admin ve el boton de reactivar", () => {
    render(<BandaDeBaja {...props} esAdmin />);
    expect(screen.getByRole("button", { name: "Reactivar" })).toBeTruthy();
    expect(screen.getByText(/Motivo: Dejó la agencia/)).toBeTruthy();
  });

  it("un jefe ve el estado pero no puede reactivar", () => {
    render(<BandaDeBaja {...props} esAdmin={false} />);
    expect(screen.getByText(/Dada de baja/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reactivar" })).toBeNull();
  });

  it("sin baja no se renderiza", () => {
    const { container } = render(<BandaDeBaja {...props} dadoDeBajaAt={null} esAdmin />);
    expect(container.textContent).toBe("");
  });
});
