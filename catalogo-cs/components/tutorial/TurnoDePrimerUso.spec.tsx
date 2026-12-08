/** @jest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import TurnoDePrimerUso, { useTurnoDePrimerUsoLibre } from "./TurnoDePrimerUso";
import { pedirConSesion } from "@/lib/client-fetch";

jest.mock("@/lib/client-fetch", () => ({ pedirConSesion: jest.fn() }));
jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
  useRouter: () => ({ replace: jest.fn() }),
}));
// El recorrido se prueba aparte; aqui basta con saber si se monta.
jest.mock("next/dynamic", () => () => {
  const Falso = ({ onCerrar }: { onCerrar: (como: "omitido" | "completado") => void }) => (
    <div role="dialog" aria-modal="true">
      <button type="button" onClick={() => onCerrar("omitido")}>
        Omitir tutorial
      </button>
    </div>
  );
  return Falso;
});

import { usePathname } from "next/navigation";

const pedir = pedirConSesion as jest.MockedFunction<typeof pedirConSesion>;
const ruta = usePathname as jest.Mock;

function respuesta(cuerpo: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    text: () => Promise.resolve(cuerpo === null ? "" : JSON.stringify(cuerpo)),
  } as unknown as Response;
}

const VISTO = { chofer: { version: 1, como: "omitido", en: "2026-01-01T00:00:00.000Z" } };

function Sonda() {
  return <span data-testid="turno">{String(useTurnoDePrimerUsoLibre())}</span>;
}

function montar(rol: "chofer" | "jefe" = "chofer") {
  return render(
    <TurnoDePrimerUso rol={rol} usuarioId="u1">
      <div data-tutorial-portal={rol} />
      <Sonda />
    </TurnoDePrimerUso>,
  );
}

function servidor(get: () => Promise<Response>, put = () => Promise.resolve(respuesta({}))) {
  pedir.mockImplementation((_url, init) =>
    (init?.method ?? "GET") === "PUT" ? put() : get(),
  );
}

describe("TurnoDePrimerUso", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/chofer/portal");
    ruta.mockReturnValue("/chofer/portal");
  });

  it("sin proveedor el hook devuelve true", () => {
    render(<Sonda />);
    expect(screen.getByTestId("turno").textContent).toBe("true");
  });

  it("abre si no se vio y se esta en la pantalla de inicio; retiene el turno hasta cerrar", async () => {
    servidor(() => Promise.resolve(respuesta(null)));
    montar();

    expect(screen.getByTestId("turno").textContent).toBe("false");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("turno").textContent).toBe("false");
  });

  it("no abre si ya se vio la version vigente y libera el turno", async () => {
    servidor(() => Promise.resolve(respuesta(VISTO)));
    montar();

    await waitFor(() => expect(screen.getByTestId("turno").textContent).toBe("true"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("no abre fuera de la pantalla de inicio", async () => {
    ruta.mockReturnValue("/chofer/servicio");
    servidor(() => Promise.resolve(respuesta(null)));
    montar();

    await waitFor(() => expect(pedir).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("turno").textContent).toBe("false");
  });

  it("no abre con el parametro seccion en la direccion", async () => {
    window.history.pushState({}, "", "/chofer/portal?seccion=retos");
    servidor(() => Promise.resolve(respuesta(null)));
    montar();

    await waitFor(() => expect(pedir).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("no abre sin el marcador de la vista cargada", async () => {
    servidor(() => Promise.resolve(respuesta(null)));
    render(
      <TurnoDePrimerUso rol="chofer" usuarioId="u1">
        <p>Portal no disponible</p>
      </TurnoDePrimerUso>,
    );

    await waitFor(() => expect(pedir).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("un GET fallido libera el turno sin abrir", async () => {
    servidor(() => Promise.reject(new Error("sin red")));
    montar();

    await waitFor(() => expect(screen.getByTestId("turno").textContent).toBe("true"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("un GET con error del servidor tambien libera el turno", async () => {
    servidor(() => Promise.resolve(respuesta({}, false)));
    montar();

    await waitFor(() => expect(screen.getByTestId("turno").textContent).toBe("true"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("omitir cierra en el acto, hace PUT fusionado con lo guardado y libera", async () => {
    servidor(() =>
      Promise.resolve(respuesta({ jefe: { version: 1, como: "completado", en: "2026-01-01T00:00:00.000Z" } })),
    );
    montar();

    fireEvent.click(await screen.findByRole("button", { name: /omitir/i }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("turno").textContent).toBe("true");

    await waitFor(() =>
      expect(pedir).toHaveBeenCalledWith(
        "/api/user-preferences/tutorial_portal",
        expect.objectContaining({ method: "PUT" }),
      ),
    );
    const put = pedir.mock.calls.find(([, init]) => init?.method === "PUT")!;
    const valor = JSON.parse(String(put[1]!.body)).value;
    expect(valor.jefe.como).toBe("completado");
    expect(valor.chofer).toEqual(
      expect.objectContaining({ version: 1, como: "omitido" }),
    );
  });

  it("si el PUT falla deja respaldo local y no reabre en el siguiente montaje", async () => {
    servidor(
      () => Promise.resolve(respuesta(null)),
      () => Promise.reject(new Error("sin red")),
    );
    const primero = montar();
    fireEvent.click(await screen.findByRole("button", { name: /omitir/i }));
    await waitFor(() => expect(window.localStorage.getItem("cs-tutorial:u1")).not.toBeNull());
    primero.unmount();

    // El servidor sigue diciendo "no visto", pero esta vez el guardado funciona.
    pedir.mockClear();
    servidor(() => Promise.resolve(respuesta(null)));
    montar();

    await waitFor(() => expect(screen.getByTestId("turno").textContent).toBe("true"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(pedir.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true),
    );
    await waitFor(() => expect(window.localStorage.getItem("cs-tutorial:u1")).toBeNull());
  });

  it("con tutorial=1 vuelve a abrirlo aunque ya se haya visto, sin guardar nada", async () => {
    window.history.pushState({}, "", "/chofer/portal?tutorial=1");
    servidor(() => Promise.resolve(respuesta(VISTO)));
    montar();

    fireEvent.click(await screen.findByRole("button", { name: /omitir/i }));
    await act(async () => undefined);
    expect(pedir.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  });
});
