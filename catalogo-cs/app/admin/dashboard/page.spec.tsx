import React from "react";

import DashboardPage from "./page";
import ServiciosPorAceptar from "@/components/erp/servicios-por-aceptar";
import TableroPersonalizable from "@/components/erp/tablero-personalizable";
import { getServiciosPorAceptar } from "@/lib/data/services";
import { getSolicitudesManuales } from "@/lib/actions/servicios-manuales";

/*
 * La pagina solo compone: aqui se comprueba lo que decide ella --que el bloque
 * de servicios por aceptar sale antes del tablero y fuera de el, y que un fallo
 * de esa lectura no tumba el centro de mando--. Todo lo demas se sustituye por
 * componentes vacios.
 */
function mockVacio() {
  return { __esModule: true, default: () => null };
}

jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => {
    throw new Error("redirect");
  }),
}));
jest.mock("@/lib/auth", () => ({
  getCurrentUser: jest.fn().mockResolvedValue({ id: "admin-1", rol: "admin" }),
  isRedirectError: (error: unknown) =>
    error instanceof Error && "digest" in error,
}));
jest.mock("@/components/erp/primitives", () => ({
  ErpPageHeader: () => null,
  codigoServicio: () => "SR-000000",
}));
jest.mock("@/components/erp/centro-de-mando", () => ({
  bloquesDeCentroDeMando: () => ({ contadores: [], ahora: [], dinero: [] }),
}));
jest.mock("@/components/erp/asuntos-pendientes", () => ({
  asuntosPendientes: () => [],
}));
jest.mock("@/components/erp/bandeja-pendiente", mockVacio);
jest.mock("@/components/erp/semana-en-curso", () => ({
  bloquesDeSemanaEnCurso: () => ({ indicadores: [], paneles: [] }),
}));
jest.mock("@/components/erp/tablero-personalizable", mockVacio);
jest.mock("@/components/erp/servicios-por-aceptar", mockVacio);
jest.mock("@/components/erp/control-de-transferencias", mockVacio);
jest.mock("@/components/erp/conciliacion-dinero", () => ({
  bloquesDeConciliacion: () => [],
}));
jest.mock("@/components/dashboard/LiveMapDynamic", mockVacio);
jest.mock("@/components/admin/god-eye/GodEyeDashboard", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
  SeccionGodEye: () => null,
}));
jest.mock("@/components/admin/god-eye/secciones", () => ({
  SECCIONES_DEL_GOD_EYE: [],
}));
jest.mock("@/components/admin/AvisosDeChoferes", mockVacio);
jest.mock("@/lib/data/employees", () => ({ getEmployees: jest.fn() }));
jest.mock("@/lib/data/drivers", () => ({ getDrivers: jest.fn() }));
jest.mock("@/lib/data/conciliacion", () => ({ getConciliacion: jest.fn() }));
jest.mock("@/lib/data/transferencias", () => ({
  getControlDeTransferencias: jest.fn(),
}));
jest.mock("@/lib/transferencias", () => ({ pendientesDeAtencion: () => 0 }));
jest.mock("@/lib/a-quien-atender", () => ({ quienAtender: () => [] }));
jest.mock("@/lib/actions/dashboard-layout", () => ({
  getDashboardLayout: jest.fn(),
}));
jest.mock("@/lib/actions/god-eye", () => ({
  getGodEyeOverviewAction: jest.fn(),
  getGodEyeActorsAction: jest.fn(),
}));
jest.mock("@/lib/actions/discipline", () => ({ getPendingAppeals: jest.fn() }));
jest.mock("@/lib/actions/work-shift", () => ({ getOffDutyStaff: jest.fn() }));
jest.mock("@/lib/actions/servicios-manuales", () => ({
  getSolicitudesManuales: jest.fn(),
}));
jest.mock("@/app/admin/liquidations/actions", () => ({
  getDebtSummary: jest.fn(),
  getWeeklySummary: jest.fn(),
}));
jest.mock("@/app/admin/dinero/actions", () => ({ getMoneyOverview: jest.fn() }));
jest.mock("@/lib/data/services", () => ({
  getServices: jest.fn().mockResolvedValue([]),
  getServiciosPorAceptar: jest.fn(),
}));

/** Recorre el arbol de elementos buscando los de un tipo, en orden. */
type Elemento = React.ReactElement<{ children?: React.ReactNode } & Record<string, unknown>>;

function buscar(
  nodo: React.ReactNode,
  tipo: unknown,
): Elemento[] {
  const hallados: Elemento[] = [];
  React.Children.forEach(nodo, (hijo) => {
    if (!React.isValidElement(hijo)) return;
    if (hijo.type === tipo) hallados.push(hijo as Elemento);
    hallados.push(
      ...buscar((hijo.props as { children?: React.ReactNode }).children, tipo),
    );
  });
  return hallados;
}

describe("Centro de Mando: servicios por aceptar", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getSolicitudesManuales).mockResolvedValue([]);
  });

  it("pasa los servicios y las solicitudes manuales al bloque", async () => {
    const servicios = [{ id: "s1", createdAt: "2026-12-07T20:00:00.000Z" }];
    jest
      .mocked(getServiciosPorAceptar)
      .mockResolvedValue(servicios as never);
    jest
      .mocked(getSolicitudesManuales)
      .mockResolvedValue([{ id: "m1" }, { id: "m2" }] as never);

    const arbol = await DashboardPage();
    const [bloque] = buscar(arbol, ServiciosPorAceptar);

    expect(bloque.props.servicios).toEqual(servicios);
    expect(bloque.props.solicitudesManuales).toBe(2);
    expect(typeof bloque.props.ahoraInicial).toBe("number");
  });

  it("sale antes del tablero personalizable y fuera de el", async () => {
    jest.mocked(getServiciosPorAceptar).mockResolvedValue([]);

    const arbol = await DashboardPage();
    const hijos = React.Children.toArray(
      (arbol as React.ReactElement<{ children: React.ReactNode }>).props
        .children,
    ) as React.ReactElement[];
    const posicion = (tipo: unknown) =>
      hijos.findIndex(
        (hijo) => React.isValidElement(hijo) && hijo.type === tipo,
      );

    expect(posicion(ServiciosPorAceptar)).toBeGreaterThanOrEqual(0);
    // Ni es hijo del tablero ni viene despues del contenedor que lo envuelve.
    expect(buscar(arbol, TableroPersonalizable)).toHaveLength(1);
    const grupos = buscar(arbol, TableroPersonalizable)[0].props.grupos as Array<{
      bloques: Array<{ id: string }>;
    }>;
    const ids = grupos.flatMap((grupo) =>
      Array.isArray(grupo.bloques) ? grupo.bloques.map((b) => b.id) : [],
    );
    expect(ids.some((id) => id.includes("por-aceptar"))).toBe(false);
    const godEye = hijos.findIndex(
      (hijo) =>
        React.isValidElement(hijo) &&
        buscar(hijo, TableroPersonalizable).length > 0,
    );
    expect(posicion(ServiciosPorAceptar)).toBeLessThan(godEye);
  });

  it("si la lectura falla, el centro de mando abre igual con el bloque vacio", async () => {
    jest
      .mocked(getServiciosPorAceptar)
      .mockRejectedValue(new Error("backend caido"));
    jest
      .mocked(getSolicitudesManuales)
      .mockRejectedValue(new Error("backend caido"));

    const arbol = await DashboardPage();
    const [bloque] = buscar(arbol, ServiciosPorAceptar);

    expect(bloque.props.servicios).toEqual([]);
    expect(bloque.props.solicitudesManuales).toBe(0);
  });
});
