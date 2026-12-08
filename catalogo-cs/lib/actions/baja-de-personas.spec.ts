/** @jest-environment node */

import { ApiError } from "@/lib/api-server";
import { quitarPersonaAction, reactivarPersonaAction } from "./baja-de-personas";

const apiFetch = jest.fn();
const revalidatePath = jest.fn();
const revalidateTag = jest.fn();

jest.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
}));
jest.mock("@/lib/api-server", () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public body?: unknown,
    ) {
      super(message);
    }
  },
}));
jest.mock("@/lib/auth", () => ({ isRedirectError: () => false }));
jest.mock("@/lib/data/catalog", () => ({ CATALOG_CACHE_TAG: "catalogo" }));

beforeEach(() => {
  apiFetch.mockReset();
  revalidatePath.mockReset();
  revalidateTag.mockReset();
});

describe("quitarPersonaAction", () => {
  it("manda el motivo por DELETE a la ruta del tipo y devuelve lo que pasó", async () => {
    apiFetch.mockResolvedValue({ resultado: "baja", mensaje: "Ana se dio de baja" });

    const resultado = await quitarPersonaAction("empleada", "e1", "Dejó la agencia ya");

    expect(apiFetch).toHaveBeenCalledWith("/employees/e1", {
      method: "DELETE",
      body: JSON.stringify({ motivo: "Dejó la agencia ya" }),
      authenticated: true,
    });
    expect(resultado).toEqual({ ok: true, resultado: "baja", mensaje: "Ana se dio de baja" });
    expect(revalidateTag).toHaveBeenCalledWith("catalogo");
  });

  it.each([
    ["usuario", "/users/x1"],
    ["chofer", "/drivers/x1"],
  ] as const)("usa la ruta de %s", async (tipo, ruta) => {
    apiFetch.mockResolvedValue({ resultado: "eliminado", mensaje: "ok" });

    await quitarPersonaAction(tipo, "x1", "Motivo suficiente");

    expect(apiFetch.mock.calls[0][0]).toBe(ruta);
  });

  it("devuelve el mensaje en español del backend cuando hay trabajo abierto", async () => {
    const mensaje = "No se puede dar de baja a Ana todavía: tiene 2 servicios abiertos";
    apiFetch.mockRejectedValue(new ApiError(mensaje, 409, { message: mensaje }));

    const resultado = await quitarPersonaAction("empleada", "e1", "Dejó la agencia ya");

    expect(resultado).toEqual({ ok: false, error: mensaje });
  });

  it("un error inesperado no filtra su texto", async () => {
    apiFetch.mockRejectedValue(new Error("violates foreign key constraint"));

    const resultado = await quitarPersonaAction("chofer", "c1", "Dejó la agencia ya");

    expect(resultado.ok).toBe(false);
    expect(JSON.stringify(resultado)).not.toMatch(/foreign key/i);
  });
});

describe("reactivarPersonaAction", () => {
  it("hace POST a /reactivar con el motivo", async () => {
    apiFetch.mockResolvedValue({ resultado: "reactivada", mensaje: "Reactivada" });

    const resultado = await reactivarPersonaAction("chofer", "c1", "Regresó con nosotros");

    expect(apiFetch).toHaveBeenCalledWith("/drivers/c1/reactivar", {
      method: "POST",
      body: JSON.stringify({ motivo: "Regresó con nosotros" }),
      authenticated: true,
    });
    expect(resultado).toMatchObject({ ok: true, resultado: "reactivada" });
  });
});
