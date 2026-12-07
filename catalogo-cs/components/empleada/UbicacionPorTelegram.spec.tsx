/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import UbicacionPorTelegram from "./UbicacionPorTelegram";
import { generarCodigoTelegramAction } from "@/lib/actions/telegram-ubicacion";
import type { UbicacionTelegram } from "@/lib/types";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/actions/telegram-ubicacion", () => ({
  generarCodigoTelegramAction: jest.fn(),
}));

const generar = generarCodigoTelegramAction as jest.Mock;

const base: UbicacionTelegram = {
  disponible: true,
  botUsername: "mi_bot",
  estado: "sin_vincular",
  motivo: null,
  vinculadoAt: null,
  ultimoUpdateAt: null,
  minutosSinNoticias: null,
};
const con = (cambios: Partial<UbicacionTelegram>) => ({ ...base, ...cambios });

beforeEach(() => jest.clearAllMocks());

it("no pinta nada sin bot configurado ni sin estado", () => {
  const { container, rerender } = render(<UbicacionPorTelegram estado={null} />);
  expect(container.firstChild).toBeNull();
  rerender(<UbicacionPorTelegram estado={con({ disponible: false })} />);
  expect(container.firstChild).toBeNull();
});

it("sin vincular ofrece el boton grande de conectar", () => {
  render(<UbicacionPorTelegram estado={base} />);
  expect(
    screen.getByRole("button", {
      name: "Conectar Telegram para compartir mi ubicación",
    }),
  ).toBeTruthy();
});

it("al conectar pide el codigo, abre la app y deja el enlace https de respaldo", async () => {
  generar.mockResolvedValue({
    ok: true,
    data: {
      enlace: "https://t.me/mi_bot?start=abc",
      enlaceApp: "tg://resolve?domain=mi_bot&start=abc",
      expiraAt: "2026-12-07T18:10:00.000Z",
    },
  });
  // jsdom no navega: se espia el clic del enlace para ver a donde iria.
  const abiertos: string[] = [];
  const clic = jest
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      abiertos.push(this.getAttribute("href") ?? "");
    });

  render(<UbicacionPorTelegram estado={base} />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Conectar Telegram para compartir mi ubicación",
    }),
  );

  const respaldo = await screen.findByRole("link", { name: /Abrir Telegram/ });
  expect(respaldo.getAttribute("href")).toBe("https://t.me/mi_bot?start=abc");
  await waitFor(() =>
    expect(abiertos).toContain("tg://resolve?domain=mi_bot&start=abc"),
  );
  clic.mockRestore();
});

it("compartiendo muestra hace cuanto se actualizo y un boton para abrir Telegram", () => {
  render(
    <UbicacionPorTelegram
      estado={con({ estado: "compartiendo", minutosSinNoticias: 3 })}
    />,
  );
  expect(screen.getByText("Compartiendo por Telegram")).toBeTruthy();
  expect(screen.getByText("Actualizada hace 3 min")).toBeTruthy();
  expect(
    screen.getByRole("link", { name: /Abrir Telegram/ }).getAttribute("href"),
  ).toBe("https://t.me/mi_bot");
});

it("sin compartir destaca el bloque con los pasos exactos", () => {
  render(
    <UbicacionPorTelegram
      estado={con({ estado: "sin_compartir", motivo: "detenida" })}
    />,
  );
  const bloque = screen.getByRole("region", {
    name: "Falta tu ubicación por Telegram",
  });
  expect(bloque.className).toContain("border-[#D4AF37]");
  for (const paso of [
    "Adjuntar (el clip)",
    "Ubicación",
    "Compartir ubicación en tiempo real",
    "Hasta que la desactive",
  ]) {
    expect(screen.getByText(paso)).toBeTruthy();
  }
  expect(screen.getByText(/Dejaste de compartirla/)).toBeTruthy();
});

it("bloqueado pide desbloquear el bot", () => {
  render(<UbicacionPorTelegram estado={con({ estado: "bloqueado" })} />);
  expect(screen.getByText("Desbloquea el bot de Telegram")).toBeTruthy();
});

it("ningun estado lleva emojis", () => {
  const emoji = /\p{Extended_Pictographic}/u;
  for (const estado of ["sin_vincular", "bloqueado", "compartiendo", "sin_compartir"] as const) {
    const { container, unmount } = render(
      <UbicacionPorTelegram estado={con({ estado, minutosSinNoticias: 1 })} />,
    );
    expect(emoji.test(container.textContent ?? "")).toBe(false);
    unmount();
  }
});
