/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";

import CasoDelServicioPanel from "./caso-del-servicio";
import type { CasoDelServicio } from "@/lib/actions/discipline";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/actions/discipline", () => ({
  closeConductReport: jest.fn(),
  resolveAppeal: jest.fn(),
}));

/*
 * El caso del servicio con `soloLectura` (auditor): se leen los reportes y las
 * calificaciones pero no hay forma de cerrar, confirmar ni anular, y los
 * enlaces se quedan en el area del auditor.
 */
const caso: CasoDelServicio = {
  servicio: {
    id: "11111111-1111-4111-8111-111111111111",
    estado: "finalizado",
    totalFinal: 3000,
    duracionPactadaHoras: 2,
    horaInicioServicio: "2026-11-10T02:00:00Z",
    createdAt: "2026-11-10T01:00:00Z",
    empleadaId: "e1",
    empleadaNombre: "Aurora",
    clienteId: "c1",
    clienteNombre: "Roberto",
    jefeEmail: null,
    choferes: [{ id: "h1", nombre: "Gerardo" }],
  },
  reports: [
    {
      id: "r1",
      direction: "client_to_employee",
      reporterType: "client",
      reporterId: "c1",
      subjectType: "employee",
      subjectId: "e1",
      serviceId: "11111111-1111-4111-8111-111111111111",
      tripId: null,
      category: "trato_inadecuado",
      description: "Trato grosero",
      priority: "alta",
      status: "nuevo",
      outcome: null,
      resolution: null,
      createdAt: "2026-11-10T03:00:00Z",
    },
  ],
  ratings: [
    {
      id: "k1",
      direction: "client_to_employee",
      stars: 1,
      comment: "Mala",
      appealStatus: "pending",
      appealReason: "No fue asi",
      createdAt: "2026-11-10T04:00:00Z",
      serviceId: "11111111-1111-4111-8111-111111111111",
    },
  ],
};

describe("CasoDelServicioPanel", () => {
  it("con soloLectura no hay botones de accion ni enlaces al admin", () => {
    render(<CasoDelServicioPanel caso={caso} soloLectura />);
    // Solo quedan los filtros de la lista (Todos, Reportes, ...), nunca una decision.
    for (const texto of [
      "Confirmar",
      "Desestimar",
      "Anular calificacion",
      "Confirmar calificacion",
    ]) {
      expect(screen.queryByRole("button", { name: texto })).toBeNull();
    }
    expect(screen.queryByText("Sancionar")).toBeNull();
    expect(screen.queryByText("Ver el servicio")).toBeNull();
    for (const enlace of screen.getAllByRole("link")) {
      expect(enlace.getAttribute("href")).toMatch(/^\/auditor\//);
    }
    expect(screen.getByText("Reservado")).toBeTruthy();
  });

  it("sin soloLectura conserva los botones de decision del admin", () => {
    render(<CasoDelServicioPanel caso={caso} />);
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desestimar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anular calificacion" })).toBeTruthy();
    expect(screen.getByText("Ver el servicio")).toBeTruthy();
  });
});
