/** @jest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TarjetaActivarAvisos from "./TarjetaActivarAvisos";
import { pedirConSesion } from "@/lib/client-fetch";
import { usePwa } from "@/components/pwa/PwaProvider";
import { useTurnoDePrimerUsoLibre } from "@/components/tutorial/TurnoDePrimerUso";

jest.mock("@/lib/client-fetch", () => ({ pedirConSesion: jest.fn() }));
jest.mock("@/components/pwa/PwaProvider", () => ({ usePwa: jest.fn() }));
jest.mock("@/components/tutorial/TurnoDePrimerUso", () => ({
  useTurnoDePrimerUsoLibre: jest.fn(),
}));
jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));

const pedir = pedirConSesion as jest.MockedFunction<typeof pedirConSesion>;
const turnoLibre = useTurnoDePrimerUsoLibre as jest.MockedFunction<
  typeof useTurnoDePrimerUsoLibre
>;
const usarPwa = usePwa as jest.MockedFunction<typeof usePwa>;

function respuesta(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}

function capacidades(
  extra: Partial<{
    platform: "ios" | "android" | "desktop";
    installed: boolean;
    pushSupported: boolean;
  }> = {},
) {
  usarPwa.mockReturnValue({
    capabilities: {
      platform: "desktop",
      installed: true,
      pushSupported: true,
      serviceWorkerSupported: true,
      ...extra,
    },
    installPromptAvailable: false,
    lastNotificationAt: null,
    promptInstall: jest.fn().mockResolvedValue(false),
    showInstallHelp: jest.fn(),
    refreshLastNotification: jest.fn().mockResolvedValue(undefined),
  });
}

/** Navegador con Notification, PushManager y service worker simulados. */
function prepararNavegador(
  permiso: NotificationPermission,
  permisoActual: NotificationPermission = "default",
  suscrito = false,
) {
  const requestPermission = jest.fn().mockResolvedValue(permiso);
  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: { permission: permisoActual, requestPermission },
  });
  Object.defineProperty(globalThis, "Notification", {
    configurable: true,
    value: window.Notification,
  });

  const suscripcion = {
    endpoint: "https://push.example/este-dispositivo",
    toJSON: () => ({
      endpoint: "https://push.example/este-dispositivo",
      keys: { p256dh: "clave-publica", auth: "clave-auth" },
    }),
    unsubscribe: jest.fn().mockResolvedValue(true),
  };
  let activa: typeof suscripcion | null = suscrito ? suscripcion : null;
  const registro = {
    pushManager: {
      getSubscription: jest.fn(() => Promise.resolve(activa)),
      subscribe: jest.fn(async () => {
        activa = suscripcion;
        return suscripcion;
      }),
    },
  };
  Object.defineProperty(window.navigator, "serviceWorker", {
    configurable: true,
    value: {
      ready: Promise.resolve(registro),
      getRegistration: jest.fn().mockResolvedValue(registro),
      register: jest.fn().mockResolvedValue(registro),
    },
  });
  return { requestPermission, registro };
}

function rutasDelBackend() {
  pedir.mockImplementation((url) => {
    if (url === "/api/push/clave-publica") {
      return Promise.resolve(respuesta({ clavePublica: "AQIDBA", activo: true }));
    }
    if (url === "/api/push/suscripciones") return Promise.resolve(respuesta({}, 201));
    return Promise.resolve(respuesta({}));
  });
}

describe("TarjetaActivarAvisos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    capacidades();
    rutasDelBackend();
    turnoLibre.mockReturnValue(true);
  });

  it("espera su turno mientras el tutorial de primer uso esta pendiente o abierto", async () => {
    prepararNavegador("granted");
    turnoLibre.mockReturnValue(false);
    const { rerender } = render(<TarjetaActivarAvisos />);

    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: /activar notificaciones/i })).toBeNull();

    turnoLibre.mockReturnValue(true);
    rerender(<TarjetaActivarAvisos />);
    expect(
      await screen.findByRole("button", { name: /activar notificaciones/i }),
    ).toBeTruthy();
  });

  it("no pide el permiso al cargar: solo muestra la tarjeta con el boton", async () => {
    const { requestPermission } = prepararNavegador("granted");
    render(<TarjetaActivarAvisos />);

    expect(
      await screen.findByRole("button", { name: /activar notificaciones/i }),
    ).toBeTruthy();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("un toque pide el permiso, suscribe y registra el dispositivo", async () => {
    const { requestPermission, registro } = prepararNavegador("granted");
    render(<TarjetaActivarAvisos />);

    fireEvent.click(
      await screen.findByRole("button", { name: /activar notificaciones/i }),
    );

    await waitFor(() => expect(registro.pushManager.subscribe).toHaveBeenCalledTimes(1));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(pedir).toHaveBeenCalledWith(
      "/api/push/suscripciones",
      expect.objectContaining({ method: "POST" }),
    );
    // Ya activo en este dispositivo: la tarjeta desaparece.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /activar notificaciones/i })).toBeNull(),
    );
  });

  it("si el usuario rechaza el permiso explica como habilitarlo en ajustes", async () => {
    prepararNavegador("denied");
    render(<TarjetaActivarAvisos />);

    fireEvent.click(
      await screen.findByRole("button", { name: /activar notificaciones/i }),
    );

    expect(await screen.findByText(/están bloqueadas/i)).toBeTruthy();
    expect(screen.getByText(/ajustes del sitio/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /activar notificaciones/i })).toBeNull();
  });

  it("con el permiso ya denegado muestra como habilitarlo, sin boton de activar", async () => {
    prepararNavegador("denied", "denied");
    render(<TarjetaActivarAvisos />);

    expect(await screen.findByText(/están bloqueadas/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /activar notificaciones/i })).toBeNull();
  });

  it("en iPhone sin instalar explica el paso de instalar la aplicacion", async () => {
    prepararNavegador("default");
    capacidades({ platform: "ios", installed: false });
    render(<TarjetaActivarAvisos />);

    expect(await screen.findByText(/instala la aplicación/i)).toBeTruthy();
    expect(screen.getByText(/Agregar a pantalla de inicio/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /activar notificaciones/i })).toBeNull();
  });

  it("no muestra nada si el navegador no soporta push", async () => {
    prepararNavegador("default");
    capacidades({ pushSupported: false });
    const { container } = render(<TarjetaActivarAvisos />);

    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("no muestra nada si este dispositivo ya esta activo", async () => {
    const { registro } = prepararNavegador("granted", "granted", true);
    const { container } = render(<TarjetaActivarAvisos />);

    await waitFor(() => expect(registro.pushManager.getSubscription).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("al cerrarla no vuelve en la sesion, pero si en la siguiente", async () => {
    prepararNavegador("default");
    const primera = render(<TarjetaActivarAvisos />);
    fireEvent.click(
      await screen.findByRole("button", { name: /cerrar aviso de notificaciones/i }),
    );
    expect(primera.container.textContent).toBe("");
    primera.unmount();

    // Misma sesion del navegador: sigue descartada.
    const mismaSesion = render(<TarjetaActivarAvisos />);
    await waitFor(() => expect(pedir).toBeDefined());
    expect(mismaSesion.container.textContent).toBe("");
    mismaSesion.unmount();

    // Sesion nueva (otra apertura del navegador): vuelve a invitar.
    window.sessionStorage.clear();
    render(<TarjetaActivarAvisos />);
    expect(
      await screen.findByRole("button", { name: /activar notificaciones/i }),
    ).toBeTruthy();
  });

  it("tolera que el almacenamiento falle al cerrar", async () => {
    prepararNavegador("default");
    const setItem = jest
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("almacenamiento bloqueado");
      });
    const { container } = render(<TarjetaActivarAvisos />);

    fireEvent.click(
      await screen.findByRole("button", { name: /cerrar aviso de notificaciones/i }),
    );

    expect(container.textContent).toBe("");
    setItem.mockRestore();
  });

  it("reserva el area segura superior solo cuando se pide", async () => {
    prepararNavegador("default");
    const { container } = render(<TarjetaActivarAvisos conAreaSegura />);
    await screen.findByRole("button", { name: /activar notificaciones/i });

    expect(container.querySelector("section")?.className).toContain("safe-area-inset-top");
  });
});
