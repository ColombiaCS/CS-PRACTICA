/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import EmployeePortalPage from "./page";
import { getCurrentUser } from "@/lib/auth";
import { sesionVigenteSinRespuesta } from "@/lib/session-probe";

jest.mock("next/navigation", () => ({
  redirect: jest.fn((destino: string) => {
    throw new Error(`redirect:${destino}`);
  }),
}));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/session-probe", () => ({ sesionVigenteSinRespuesta: jest.fn() }));
jest.mock("@/lib/roles", () => ({ inicioParaRol: () => "/" }));
jest.mock("@/lib/actions/employee-portal", () => ({
  getEmployeePortalData: jest.fn(async () => ({ success: false, error: "No se pudo conectar" })),
  getMyWeeklyPhotos: jest.fn(),
}));
jest.mock("@/lib/actions/telegram-ubicacion", () => ({ getEstadoTelegram: jest.fn(async () => null) }));
jest.mock("@/lib/actions/work-shift", () => ({ getMyWorkShift: jest.fn(async () => null) }));
jest.mock("@/lib/actions/retos-del-personal", () => ({ obtenerMisRetos: jest.fn(async () => []) }));
jest.mock("@/components/empleada/EmployeePortalView", () => ({ __esModule: true, default: () => null }));

const usuario = getCurrentUser as jest.Mock;
const sinRespuesta = sesionVigenteSinRespuesta as jest.Mock;
const props = { searchParams: Promise.resolve({}) };

beforeEach(() => jest.clearAllMocks());

it("con el backend caido enseña el fallo y ofrece reintentar, sin ir al login", async () => {
  usuario.mockResolvedValue(null);
  sinRespuesta.mockResolvedValue(true);
  render(await EmployeePortalPage(props));
  expect(screen.getByText("No se pudo cargar tu portal")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Volver a intentar" }).getAttribute("href")).toBe("/empleada/portal");
});

it("un 401 real manda al login", async () => {
  usuario.mockResolvedValue(null);
  sinRespuesta.mockResolvedValue(false);
  await expect(EmployeePortalPage(props)).rejects.toThrow("redirect:/ingresar");
});

it("con sesion pero sin datos del portal muestra el mismo fallo", async () => {
  usuario.mockResolvedValue({ rol: "empleada" });
  render(await EmployeePortalPage(props));
  expect(screen.getByText("No se pudo conectar")).toBeTruthy();
});
