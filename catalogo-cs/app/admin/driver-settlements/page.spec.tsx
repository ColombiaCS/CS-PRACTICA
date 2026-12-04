/** @jest-environment node */

import DriverSettlementsPage from "./page";

const redirect = jest.fn((destino: string) => {
  throw new Error(`REDIRECT:${destino}`);
});
const getCurrentUser = jest.fn();
const getDriverSettlements = jest.fn();

jest.mock("next/navigation", () => ({
  redirect: (destino: string) => redirect(destino),
}));
jest.mock("@/lib/auth", () => ({
  getCurrentUser: () => getCurrentUser(),
  isRedirectError: () => false,
}));
jest.mock("@/app/admin/transport/actions", () => ({
  getDriverSettlements: (...args: unknown[]) => getDriverSettlements(...args),
}));
jest.mock("@/components/erp/driver-settlements-client", () => ({
  __esModule: true,
  default: (props: unknown) => props,
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("/admin/driver-settlements", () => {
  it("un jefe vuelve al Centro de Mando en vez de ver la pantalla de error", async () => {
    getCurrentUser.mockResolvedValue({ rol: "jefe" });

    await expect(DriverSettlementsPage()).rejects.toThrow(
      "REDIRECT:/admin/dashboard",
    );
    // El backend solo admite admin: ni siquiera se pide el corte.
    expect(getDriverSettlements).not.toHaveBeenCalled();
  });

  it("sin sesion manda a ingresar", async () => {
    getCurrentUser.mockResolvedValue(null);

    await expect(DriverSettlementsPage()).rejects.toThrow("REDIRECT:/ingresar");
  });

  it("si la fuente cae, el admin ve la tabla vacia y no un error", async () => {
    getCurrentUser.mockResolvedValue({ rol: "admin" });
    getDriverSettlements.mockRejectedValue(new Error("backend caido"));

    const pagina = (await DriverSettlementsPage()) as unknown as {
      props: { trips: unknown[]; canSettle: boolean };
    };

    expect(pagina.props.trips).toEqual([]);
    expect(pagina.props.canSettle).toBe(true);
  });
});
