/** @jest-environment node */

import AvisoDeNotificaciones from "./AvisoDeNotificaciones";
import TarjetaActivarAvisos from "./TarjetaActivarAvisos";
import { getCurrentUser } from "@/lib/auth";

jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("./TarjetaActivarAvisos", () => ({
  __esModule: true,
  default: () => null,
}));

const usuario = getCurrentUser as jest.Mock;

describe("AvisoDeNotificaciones", () => {
  it("sin sesion no renderiza nada: ni login ni catalogo anonimo", async () => {
    usuario.mockResolvedValue(null);

    expect(await AvisoDeNotificaciones({})).toBeNull();
  });

  it.each(["admin", "jefe", "empleada", "chofer", "auditor", "cliente"])(
    "con sesion de %s monta la tarjeta",
    async (rol) => {
      usuario.mockResolvedValue({ id: "u1", rol });

      const elemento = await AvisoDeNotificaciones({ conAreaSegura: true });

      expect(elemento?.type).toBe(TarjetaActivarAvisos);
      expect(elemento?.props.conAreaSegura).toBe(true);
    },
  );
});
