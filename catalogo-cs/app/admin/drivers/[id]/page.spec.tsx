/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import DriverDetailPage from "./page";
import { getCurrentUser } from "@/lib/auth";
import { getDriver } from "@/lib/data/drivers";
import { getDriverReport } from "@/app/admin/liquidations/actions";
import { getDriversMoneyOverview } from "@/app/admin/dinero/actions";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
jest.mock("@/lib/auth", () => ({
  getCurrentUser: jest.fn(),
  isRedirectError: () => false,
}));
jest.mock("@/lib/data/drivers", () => ({
  getDriver: jest.fn(),
  getDriverHistory: jest.fn().mockResolvedValue(null),
}));
jest.mock("@/app/admin/liquidations/actions", () => ({ getDriverReport: jest.fn() }));
jest.mock("@/app/admin/dinero/actions", () => ({ getDriversMoneyOverview: jest.fn() }));
jest.mock("@/app/admin/transport/actions", () => ({
  payDriverSettlement: jest.fn(),
  undoDriverSettlement: jest.fn(),
}));
jest.mock("@/components/dashboard/LiveMapDynamic", () => ({ __esModule: true, default: () => null }));
jest.mock("@/lib/actions/baja-de-personas", () => ({
  quitarPersonaAction: jest.fn(),
  reactivarPersonaAction: jest.fn(),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const usuario = getCurrentUser as jest.Mock;
const reporte = {
  driver: { id: "c1", name: "Gerardo" },
  period: { startDate: "2026-11-30", endDate: "2026-12-06" },
  trips: [],
  weeklySettlement: { status: "preview", totalPay: 180, confirmedAt: null },
};
const props = {
  params: Promise.resolve({ id: "c1" }),
  searchParams: Promise.resolve({ start: "2026-11-30", end: "2026-12-06" }),
};

beforeEach(() => {
  jest.clearAllMocks();
  (getDriver as jest.Mock).mockResolvedValue({
    id: "c1",
    nombre: "Gerardo",
    telefono: "442",
    disponible: true,
    ubicacionLat: null,
    ubicacionLng: null,
    ultimaUbicacionAt: null,
    usuario: null,
  });
  (getDriverReport as jest.Mock).mockResolvedValue(reporte);
  (getDriversMoneyOverview as jest.Mock).mockResolvedValue({ drivers: [], totals: {} });
});

it("el admin ve el dinero del chofer con marcar pagado", async () => {
  usuario.mockResolvedValue({ rol: "admin" });
  render(await DriverDetailPage(props));

  // El dinero vive en su propia pestana: montado pero oculto hasta elegirla.
  expect(screen.getByRole("tab", { name: "Dinero" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Dinero del chofer", hidden: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Marcar pagado", hidden: true })).toBeTruthy();
  expect(getDriverReport).toHaveBeenCalledWith("2026-11-30", "2026-12-06", "c1");
});

it("un jefe ve el perfil pero no el dinero, y no se le piden las cifras", async () => {
  usuario.mockResolvedValue({ rol: "jefe" });
  render(await DriverDetailPage(props));

  expect(screen.queryByRole("region", { name: "Dinero del chofer", hidden: true })).toBeNull();
  expect(getDriverReport).not.toHaveBeenCalled();
  expect(getDriversMoneyOverview).not.toHaveBeenCalled();
});

it("si el corte no carga, el perfil sigue y la seccion de dinero se omite", async () => {
  usuario.mockResolvedValue({ rol: "admin" });
  (getDriverReport as jest.Mock).mockRejectedValue(new Error("sin red"));
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  render(await DriverDetailPage(props));

  expect(screen.getByText("Datos del chofer")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Dinero del chofer", hidden: true })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Dinero" })).toBeNull();
});
