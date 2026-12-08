/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import PanelDeAyuda from "./PanelDeAyuda";
import {
  obtenerGuiaAction,
  preguntarAction,
  valorarConsultaAction,
} from "@/lib/actions/asistente-del-sistema";
import { buscarSecciones, type GuiaDelRol } from "@/lib/asistente-del-sistema";

jest.mock("@/lib/actions/asistente-del-sistema", () => ({
  obtenerGuiaAction: jest.fn(),
  preguntarAction: jest.fn(),
  valorarConsultaAction: jest.fn(),
}));
jest.mock("next/navigation", () => ({ usePathname: () => "/chofer/portal" }));
jest.mock("next/link", () => {
  const Enlace = ({ href, children, onClick, className }: { href: string; children: React.ReactNode; onClick?: () => void; className?: string }) => (
    <a href={href} onClick={onClick} className={className}>
      {children}
    </a>
  );
  return Enlace;
});

const guiaMock = obtenerGuiaAction as jest.Mock;
const preguntarMock = preguntarAction as jest.Mock;
const valorarMock = valorarConsultaAction as jest.Mock;

const portal = { id: "chofer-portal", ruta: "/chofer/portal", titulo: "Mi portal" };

function guia(asistenteDisponible: boolean): GuiaDelRol {
  return {
    rol: "chofer",
    version: 1,
    asistenteDisponible,
    pantallas: [portal],
    sugerencias: ["Como acepto un viaje"],
    secciones: [
      { id: "a", titulo: "Abrir y cerrar la jornada", texto: "Usa el interruptor de jornada.", pantallas: [portal] },
      { id: "b", titulo: "Ajustes", texto: "Avisos y contrasena.", pantallas: [] },
    ],
  };
}

beforeAll(() => {
  // jsdom no implementa el dialogo modal: se simula solo lo que usa el panel.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("PanelDeAyuda: guia", () => {
  it("carga la guia al abrir y la filtra con el buscador", async () => {
    guiaMock.mockResolvedValue({ ok: true, guia: guia(false) });
    render(<PanelDeAyuda />);
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));

    expect(await screen.findByText("Abrir y cerrar la jornada")).toBeTruthy();
    expect(screen.getByText("Ajustes")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("Buscar en la guia"), {
      target: { value: "jornada" },
    });
    expect(screen.queryByText("Ajustes")).toBeNull();
    expect(screen.getByRole("link", { name: /Ir a Mi portal/ }).getAttribute("href")).toBe("/chofer/portal");
  });

  it("sin asistente no muestra la pestana Preguntar", async () => {
    guiaMock.mockResolvedValue({ ok: true, guia: guia(false) });
    render(<PanelDeAyuda />);
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    await screen.findByText("Abrir y cerrar la jornada");
    expect(screen.queryByRole("tab", { name: "Preguntar" })).toBeNull();
  });

  it("si la guia no carga avisa y permite reintentar", async () => {
    guiaMock.mockResolvedValueOnce({ ok: false, mensaje: "No se pudo cargar la guia." });
    render(<PanelDeAyuda />);
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    guiaMock.mockResolvedValueOnce({ ok: true, guia: guia(false) });
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Abrir y cerrar la jornada")).toBeTruthy();
  });
});

describe("PanelDeAyuda: preguntar", () => {
  async function abrirPreguntar() {
    guiaMock.mockResolvedValue({ ok: true, guia: guia(true) });
    render(<PanelDeAyuda />);
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Preguntar" }));
  }

  it("muestra el aviso, envia la pregunta con la pantalla actual y pinta los enlaces del catalogo", async () => {
    preguntarMock.mockResolvedValue({
      ok: true,
      respuesta: {
        modo: "ia",
        consultaId: "c1",
        respuesta: "Abre el interruptor en Resumen.",
        pantallas: [portal],
        secciones: [],
      },
    });
    await abrirPreguntar();
    expect(screen.getByText(/Asistente con IA\. Puede equivocarse/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Como acepto un viaje" }));
    expect(await screen.findByText("Abre el interruptor en Resumen.")).toBeTruthy();
    expect(preguntarMock).toHaveBeenCalledWith(
      expect.objectContaining({ pregunta: "Como acepto un viaje", pantalla: "chofer-portal" }),
    );
    expect(screen.getAllByRole("link", { name: /Ir a Mi portal/ }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Si" }));
    expect(valorarMock).toHaveBeenCalledWith("c1", true);
    expect(await screen.findByText("Gracias por avisar")).toBeTruthy();
  });

  it("en modo guia muestra el motivo y las secciones parecidas", async () => {
    preguntarMock.mockResolvedValue({
      ok: true,
      respuesta: {
        modo: "guia",
        motivo: "sin_ia",
        consultaId: null,
        respuesta: "El asistente no esta disponible ahora. Esto puede ayudarte mientras tanto.",
        pantallas: [],
        secciones: guia(true).secciones.slice(0, 1),
      },
    });
    await abrirPreguntar();
    fireEvent.change(screen.getByLabelText("Tu pregunta"), { target: { value: "como abro mi jornada" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pregunta" }));
    expect(await screen.findByText(/no esta disponible ahora/)).toBeTruthy();
    expect(screen.getByText("Abrir y cerrar la jornada")).toBeTruthy();
  });

  it("si el servidor falla, cae al buscador local sin mostrar el error crudo", async () => {
    preguntarMock.mockResolvedValue({ ok: false, mensaje: "El asistente no esta disponible ahora. La guia sigue funcionando." });
    await abrirPreguntar();
    fireEvent.change(screen.getByLabelText("Tu pregunta"), { target: { value: "jornada" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pregunta" }));
    await waitFor(() => expect(screen.getByText(/La guia sigue funcionando/)).toBeTruthy());
    expect(screen.getByText("Abrir y cerrar la jornada")).toBeTruthy();
  });
});

describe("buscarSecciones", () => {
  it("ignora tildes y devuelve todo con la consulta vacia", () => {
    const s = guia(false).secciones;
    expect(buscarSecciones(s, "")).toHaveLength(2);
    expect(buscarSecciones(s, "contraseña")).toHaveLength(1);
  });
});

describe("textos del panel", () => {
  it("no llevan emojis", async () => {
    guiaMock.mockResolvedValue({ ok: true, guia: guia(true) });
    const { container } = render(<PanelDeAyuda />);
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    await screen.findByRole("tab", { name: "Preguntar" });
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? "")).toBe(false);
  });
});
