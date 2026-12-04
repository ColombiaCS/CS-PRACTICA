/** @jest-environment node */
import LiquidationsPage from "./page";
import LiquidacionEmpleadaPage from "./[id]/page";
import DriverSettlementsPage from "../driver-settlements/page";

/*
 * La hoja de corte, el corte individual y los cortes de choferes se fundieron
 * con el dinero del personal. Estas rutas solo redirigen: lo que se prueba es
 * que un enlace guardado abre la misma semana en el sitio nuevo.
 */
const redirect = jest.fn((destino: string) => {
  throw new Error(`REDIRECT:${destino}`);
});
const getCurrentUser = jest.fn();

jest.mock("next/navigation", () => ({
  redirect: (destino: string) => redirect(destino),
}));
jest.mock("@/lib/auth", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  getCurrentUser.mockResolvedValue({ rol: "admin" });
});

it("la hoja de corte lleva al dinero del personal", () => {
  expect(() => LiquidationsPage()).toThrow("REDIRECT:/admin/dinero");
});

describe("corte individual", () => {
  it("abre la seccion servicios de la ficha con el mismo periodo", async () => {
    await expect(
      LiquidacionEmpleadaPage({
        params: Promise.resolve({ id: "person-1" }),
        searchParams: Promise.resolve({ start: "2026-10-12", end: "2026-10-18" }),
      }),
    ).rejects.toThrow(
      "REDIRECT:/admin/dinero/person-1?start=2026-10-12&end=2026-10-18&seccion=servicios",
    );
  });

  it("sin periodo deja que la ficha use la semana en curso", async () => {
    await expect(
      LiquidacionEmpleadaPage({
        params: Promise.resolve({ id: "person-1" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("REDIRECT:/admin/dinero/person-1?seccion=servicios");
  });

  it("descarta fechas que no son de calendario en vez de reenviarlas", async () => {
    await expect(
      LiquidacionEmpleadaPage({
        params: Promise.resolve({ id: "person-1" }),
        searchParams: Promise.resolve({ start: "ayer", end: "2026-10-18&x=1" }),
      }),
    ).rejects.toThrow("REDIRECT:/admin/dinero/person-1?seccion=servicios");
  });

  it("sin sesion manda a ingresar", async () => {
    getCurrentUser.mockResolvedValue(null);
    await expect(
      LiquidacionEmpleadaPage({
        params: Promise.resolve({ id: "person-1" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("REDIRECT:/ingresar");
  });
});

describe("cortes de choferes", () => {
  it("el admin va a la pestana Choferes", async () => {
    await expect(DriverSettlementsPage()).rejects.toThrow(
      "REDIRECT:/admin/dinero?tab=choferes",
    );
  });

  it("un jefe vuelve al Centro de Mando en vez de ver la pantalla de error", async () => {
    getCurrentUser.mockResolvedValue({ rol: "jefe" });
    await expect(DriverSettlementsPage()).rejects.toThrow(
      "REDIRECT:/admin/dashboard",
    );
  });
});
