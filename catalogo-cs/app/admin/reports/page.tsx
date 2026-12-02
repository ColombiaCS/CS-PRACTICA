import { redirect } from "next/navigation";

import DisciplinaClient from "@/components/erp/disciplina-client";
import ReportsDashboard from "@/components/employee-reports/reports-dashboard";
import {
  getConductReports,
  getPendingAppeals,
  getSanctions,
} from "@/lib/actions/discipline";
import { getDirectorio } from "@/lib/actions/directorio";
import {
  getEmployeeReportDashboard,
  getEmployeeReports,
  getReportAdmins,
} from "@/lib/actions/employee-reports";
import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

const VACIA = { items: [], total: 0, page: 1, limit: 20, pages: 0 };
const RESUMEN_VACIO = {
  summary: { newCases: 0, urgentCases: 0, employeesOverTolerance: 0 },
  tolerance: [],
};

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol === "jefe") redirect("/jefe/reportes");
  if (user.rol !== "admin") redirect("/ingresar");

  const [reports, sanctions, appeals, directorio, casos, resumenCasos, admins] =
    await Promise.all([
      optionalSource(getConductReports(), [], "disciplina"),
      optionalSource(getSanctions(), [], "disciplina"),
      optionalSource(getPendingAppeals(), [], "disciplina"),
      getDirectorio(),
      // Los reportes del cliente y del chofer sobre una modelo viven en
      // `employee_reports`, otra tabla que la de conducta: sin esta lista
      // nadie los veia (DIS-10).
      optionalSource(
        getEmployeeReports({ page: 1, limit: 20 }),
        VACIA,
        "reportes de modelos",
      ),
      optionalSource(
        getEmployeeReportDashboard(),
        RESUMEN_VACIO,
        "reportes de modelos",
      ),
      optionalSource(getReportAdmins(), [], "reportes de modelos"),
    ]);

  return (
    <div className="flex flex-col gap-10">
      <DisciplinaClient
        role="admin"
        initialReports={reports ?? []}
        initialSanctions={sanctions ?? []}
        initialAppeals={appeals ?? []}
        directorio={directorio}
      />
      <ReportsDashboard
        role="admin"
        initialReports={casos ?? VACIA}
        initialSummary={(resumenCasos ?? RESUMEN_VACIO).summary}
        initialTolerance={(resumenCasos ?? RESUMEN_VACIO).tolerance}
        admins={admins ?? []}
      />
    </div>
  );
}
