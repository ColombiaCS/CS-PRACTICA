/** @jest-environment node */
import AuditorPage from "./page";
import CortesAuditorPage from "./cortes/page";
import CorteAuditorPage from "./cortes/[id]/page";

/*
 * El area del auditor perdio su hoja de corte: sus rutas viejas redirigen al
 * dinero, que reutiliza las mismas vistas en solo lectura.
 */
const redirect = jest.fn((destino: string) => {
  throw new Error(`REDIRECT:${destino}`);
});

jest.mock("next/navigation", () => ({
  redirect: (destino: string) => redirect(destino),
}));
jest.mock("@/lib/auth", () => ({
  getCurrentUser: jest.fn(async () => ({ rol: "auditor" })),
}));

it("el inicio y la hoja de corte llevan al dinero del auditor", () => {
  expect(() => AuditorPage()).toThrow("REDIRECT:/auditor/dinero");
  expect(() => CortesAuditorPage()).toThrow("REDIRECT:/auditor/dinero");
});

it("el corte individual abre la ficha del auditor en servicios con su periodo", async () => {
  await expect(
    CorteAuditorPage({
      params: Promise.resolve({ id: "e1" }),
      searchParams: Promise.resolve({ start: "2026-11-23", end: "2026-11-29" }),
    }),
  ).rejects.toThrow(
    "REDIRECT:/auditor/dinero/e1?start=2026-11-23&end=2026-11-29&seccion=servicios",
  );
});
