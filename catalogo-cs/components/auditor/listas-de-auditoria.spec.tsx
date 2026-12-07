/** @jest-environment jsdom */
import { render, screen, within } from "@testing-library/react";

import ExpedienteDeLectura from "./expediente-de-lectura";
import {
  FiltrosPorEnlace,
  ListaDeCalificaciones,
  ListaDePromedios,
  ListaDeReportesDeConducta,
  ListaDeSanciones,
} from "./listas-de-auditoria";
import type {
  CalificacionRegistrada,
  ConductReport,
  DisciplinarySanction,
  Dossier,
  PromedioDePersona,
} from "@/lib/actions/discipline";

/*
 * Las listas del auditor solo leen: ningun boton de accion, y cada fila es un
 * enlace estirado hacia el detalle del propio area del auditor, nunca hacia las
 * pantallas del admin (que el auditor no puede abrir).
 */
const SERVICIO = "11111111-1111-4111-8111-111111111111";
const PERSONA = "22222222-2222-4222-8222-222222222222";

const reporte: ConductReport = {
  id: "r1",
  direction: "client_to_employee",
  reporterType: "client",
  reporterId: "c1",
  reporterName: "Roberto",
  subjectType: "employee",
  subjectId: PERSONA,
  subjectName: "Aurora",
  serviceId: SERVICIO,
  tripId: null,
  category: "trato_inadecuado",
  description: "Trato grosero",
  priority: "alta",
  status: "nuevo",
  outcome: null,
  resolution: null,
  createdAt: "2026-11-10T12:00:00Z",
};

const sancion: DisciplinarySanction = {
  id: "s1",
  subjectType: "driver",
  subjectId: PERSONA,
  subjectName: "Gerardo",
  type: "fine",
  status: "active",
  reason: "Llego tarde",
  fineAmount: 500,
  startsAt: "2026-11-10T12:00:00Z",
  endsAt: null,
  createdAt: "2026-11-10T12:00:00Z",
};

const calificacion: CalificacionRegistrada = {
  id: "k1",
  direction: "client_to_employee",
  stars: 1,
  comment: "Mala atencion",
  appealStatus: "pending",
  appealReason: "No fue asi",
  createdAt: "2026-11-10T12:00:00Z",
  serviceId: null,
  calificador: "Roberto",
  calificado: "Aurora",
  calificadoId: PERSONA,
  calificadoTipo: "employee",
};

const promedio: PromedioDePersona = {
  direction: "employee_to_driver",
  subjectType: "driver",
  subjectId: PERSONA,
  nombre: "Gerardo",
  average: 2.5,
  count: 4,
  lowCount: 2,
  pendingAppeals: 1,
};

function sinBotonesNiEnlacesDeAdmin() {
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  for (const enlace of screen.queryAllByRole("link")) {
    expect(enlace.getAttribute("href")).not.toMatch(/^\/admin/);
  }
}

describe("listas del auditor", () => {
  it("los reportes enlazan al caso del auditor con enlace estirado y sin botones", () => {
    render(<ListaDeReportesDeConducta reportes={[reporte]} />);
    const enlaces = screen
      .getAllByRole("link")
      .map((enlace) => enlace.getAttribute("href"));
    expect(new Set(enlaces)).toEqual(new Set([`/auditor/reportes/caso/${SERVICIO}`]));
    expect(screen.getAllByRole("link")[0].className).toContain("after:inset-0");
    expect(screen.getAllByText("Roberto").length).toBeGreaterThan(0);
    sinBotonesNiEnlacesDeAdmin();
  });

  it("un reporte sin servicio abre el expediente de la persona", () => {
    render(
      <ListaDeReportesDeConducta reportes={[{ ...reporte, serviceId: null }]} />,
    );
    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe(
      `/auditor/calificaciones/employee/${PERSONA}`,
    );
  });

  it("las sanciones abren el expediente, con la multa en importe", () => {
    render(<ListaDeSanciones sanciones={[sancion]} />);
    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe(
      `/auditor/calificaciones/driver/${PERSONA}`,
    );
    expect(screen.getAllByText(/500/).length).toBeGreaterThan(0);
    sinBotonesNiEnlacesDeAdmin();
  });

  it("las calificaciones muestran la apelacion pero ningun boton de resolverla", () => {
    render(<ListaDeCalificaciones calificaciones={[calificacion]} />);
    expect(screen.getAllByText("Apelación pendiente").length).toBeGreaterThan(0);
    expect(screen.queryByText(/anular|confirmar/i)).toBeNull();
    sinBotonesNiEnlacesDeAdmin();
  });

  it("los promedios abren el expediente de cada persona", () => {
    render(<ListaDePromedios promedios={[promedio]} />);
    expect(screen.getAllByRole("link")[0].getAttribute("href")).toBe(
      `/auditor/calificaciones/driver/${PERSONA}`,
    );
    expect(screen.getAllByText("2.50").length).toBeGreaterThan(0);
    sinBotonesNiEnlacesDeAdmin();
  });

  it("los filtros navegan por enlace y marcan el activo", () => {
    render(
      <FiltrosPorEnlace
        etiqueta="Estado"
        opciones={[
          { etiqueta: "Todos", href: "/auditor/reportes", activa: true },
          { etiqueta: "Abiertos", href: "/auditor/reportes?estado=abiertos", activa: false },
        ]}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Estado" });
    expect(within(nav).getByRole("link", { name: "Todos" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Abiertos" }).getAttribute("aria-current")).toBeNull();
  });

  it("el expediente no lleva botones ni enlaces del admin", () => {
    const dossier: Dossier = {
      subjectType: "employee",
      subjectId: PERSONA,
      subjectName: "Aurora",
      ratings: [{ direction: "client_to_employee", average: 4.5, count: 10 }],
      reports: [reporte],
      reportsMade: [],
      sanctions: [{ ...sancion, subjectType: "employee" }],
    };
    render(
      <ExpedienteDeLectura
        dossier={dossier}
        comentarios={[{ stars: 2, comment: "Tarde", createdAt: "2026-11-10T12:00:00Z", origen: "cliente" }]}
        historial={[{ id: "h1", average: "4.5", ratingCount: 10, createdAt: "2026-11-10T12:00:00Z" }]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Aurora" })).toBeTruthy();
    expect(screen.getByText("4.50")).toBeTruthy();
    sinBotonesNiEnlacesDeAdmin();
  });
});
