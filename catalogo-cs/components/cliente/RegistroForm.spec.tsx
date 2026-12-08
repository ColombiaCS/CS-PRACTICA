/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import RegistroForm from "./RegistroForm";

jest.mock("@/lib/actions/cliente-auth", () => ({ registroAction: jest.fn() }));
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

// REF-04: un enlace con `ref` que no sirve se ignoraba sin avisar.
describe("RegistroForm y el codigo de invitacion", () => {
  it("avisa cuando el enlace trae un codigo que no es valido", () => {
    render(<RegistroForm codigoInvalido />);
    expect(screen.getByRole("status").textContent).toContain("no es válido");
  });

  it("no avisa de nada sin codigo", () => {
    render(<RegistroForm />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("con un codigo valido muestra la invitacion y no el aviso", () => {
    render(<RegistroForm codigoReferido="ABCDEFGH" />);
    expect(screen.getByText("ABCDEFGH")).toBeTruthy();
    expect(screen.queryByText(/no es válido/)).toBeNull();
  });
});

describe("RegistroForm en modo exclusivo", () => {
  it("usa el texto del boton que recibe", () => {
    render(<RegistroForm textoDelBoton="Solicitar acceso" textoPendiente="Enviando solicitud" />);
    expect(screen.getByRole("button", { name: "Solicitar acceso" })).toBeTruthy();
  });

  it("sin texto propio mantiene Crear cuenta", () => {
    render(<RegistroForm />);
    expect(screen.getByRole("button", { name: "Crear cuenta" })).toBeTruthy();
  });
});
