/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";

import ReportsDashboard from "./reports-dashboard";
import type { EmployeeReportsPage } from "@/lib/types";

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/actions/employee-reports", () => ({
  getEmployeeReports: jest.fn(),
  getEmployeeReportDashboard: jest.fn(),
  getEmployeeReportDetail: jest.fn(),
  takeEmployeeReport: jest.fn(),
  startEmployeeReportReview: jest.fn(),
  assignEmployeeReport: jest.fn(),
  changeEmployeeReportPriority: jest.fn(),
  addEmployeeReportNote: jest.fn(),
  closeEmployeeReport: jest.fn(),
}));

const vacia: EmployeeReportsPage = { items: [], total: 0, page: 1, limit: 20, pages: 0 };
const tolerancia = [
  {
    employeeId: "e1",
    employeeName: "Aurora",
    reports90Days: 3,
    reportsHistorical: 5,
    extensions30Days: 1,
    extensionsHistorical: 2,
    reportsOverTolerance: true,
    extensionsOverTolerance: false,
    reportTolerance: 3,
    extensionTolerance: 5,
  },
];

function abrirTolerancia(role: "admin" | "auditor") {
  render(
    <ReportsDashboard
      role={role}
      initialReports={vacia}
      initialSummary={{ newCases: 0, urgentCases: 0, employeesOverTolerance: 1 }}
      initialTolerance={tolerancia}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Niveles de tolerancia" }));
}

describe("ReportsDashboard", () => {
  it("al auditor la tolerancia lo lleva a su expediente, no al del admin", () => {
    abrirTolerancia("auditor");
    expect(screen.getByRole("link", { name: "Aurora" }).getAttribute("href")).toBe(
      "/auditor/calificaciones/employee/e1",
    );
  });

  it("al admin lo sigue llevando a la ficha de la modelo", () => {
    abrirTolerancia("admin");
    expect(screen.getByRole("link", { name: "Aurora" }).getAttribute("href")).toBe(
      "/admin/modelos/e1",
    );
  });

  it("el titulo y los filtros iniciales se pueden fijar (quejas de clientes)", () => {
    render(
      <ReportsDashboard
        role="auditor"
        title="Reportes de clientes sobre modelos"
        initialFilters={{ page: 1, limit: 20, origin: "cliente" }}
        initialReports={vacia}
        initialSummary={{ newCases: 0, urgentCases: 0, employeesOverTolerance: 0 }}
        initialTolerance={[]}
      />,
    );
    expect(screen.getByText("Reportes de clientes sobre modelos")).toBeTruthy();
    expect((screen.getByLabelText("Origen") as HTMLSelectElement).value).toBe("cliente");
  });
});
