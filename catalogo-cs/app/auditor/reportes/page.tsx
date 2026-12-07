import { redirect } from "next/navigation";

import ReportsDashboard from "@/components/employee-reports/reports-dashboard";
import {
  FiltrosPorEnlace,
  ListaDeReportesDeConducta,
} from "@/components/auditor/listas-de-auditoria";
import { ErpPageHeader } from "@/components/erp/primitives";
import { getConductReports, type PersonType } from "@/lib/actions/discipline";
import {
  getEmployeeReportDashboard,
  getEmployeeReports,
} from "@/lib/actions/employee-reports";
import { getCurrentUser } from "@/lib/auth";
import { PERSONA_LABEL } from "@/lib/disciplina-etiquetas";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

const VACIA = { items: [], total: 0, page: 1, limit: 20, pages: 0 };
const RESUMEN_VACIO = {
  summary: { newCases: 0, urgentCases: 0, employeesOverTolerance: 0 },
  tolerance: [],
};

const PERSONAS: PersonType[] = ["employee", "driver", "client", "boss"];
const ESTADOS = [
  { id: "todos", etiqueta: "Todos" },
  { id: "abiertos", etiqueta: "Abiertos" },
  { id: "cerrados", etiqueta: "Cerrados" },
] as const;

/**
 * Reportes de todo el sistema en modo lectura: los reportes de conducta contra
 * empleadas, choferes, clientes y jefes, y los reportes que clientes y choferes
 * levantan sobre las modelos (con su nivel de tolerancia). Sin acciones: ni
 * tomar, asignar, resolver ni descartar.
 */
export default async function ReportesAuditorPage({
  searchParams,
}: {
  searchParams: Promise<{ persona?: string; estado?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { persona, estado } = await searchParams;
  const personaActiva = PERSONAS.find((tipo) => tipo === persona);
  const estadoActivo = ESTADOS.find((item) => item.id === estado)?.id ?? "todos";

  const [conducta, casos, resumenCasos] = await Promise.all([
    optionalSource(getConductReports(), [], "reportes de conducta del auditor"),
    optionalSource(
      getEmployeeReports({ page: 1, limit: 20 }),
      VACIA,
      "reportes de modelos del auditor",
    ),
    optionalSource(
      getEmployeeReportDashboard(),
      RESUMEN_VACIO,
      "resumen de reportes del auditor",
    ),
  ]);

  const visibles = (conducta ?? []).filter(
    (reporte) =>
      (!personaActiva || reporte.subjectType === personaActiva) &&
      (estadoActivo === "todos" ||
        (estadoActivo === "abiertos"
          ? reporte.status !== "cerrado"
          : reporte.status === "cerrado")),
  );

  const href = (nuevaPersona?: string, nuevoEstado?: string) => {
    const params = new URLSearchParams();
    if (nuevaPersona) params.set("persona", nuevaPersona);
    if (nuevoEstado && nuevoEstado !== "todos") params.set("estado", nuevoEstado);
    const texto = params.toString();
    return texto ? `/auditor/reportes?${texto}` : "/auditor/reportes";
  };

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-5">
        <ErpPageHeader
          title="Reportes"
          description="Reportes de conducta de todo el sistema. Solo lectura."
        />
        <FiltrosPorEnlace
          etiqueta="Persona reportada"
          opciones={[
            { etiqueta: "Todas", href: href(undefined, estadoActivo), activa: !personaActiva },
            ...PERSONAS.map((tipo) => ({
              etiqueta: PERSONA_LABEL[tipo],
              href: href(tipo, estadoActivo),
              activa: personaActiva === tipo,
            })),
          ]}
        />
        <FiltrosPorEnlace
          etiqueta="Estado"
          opciones={ESTADOS.map((item) => ({
            etiqueta: item.etiqueta,
            href: href(personaActiva, item.id),
            activa: estadoActivo === item.id,
          }))}
        />
        <ListaDeReportesDeConducta
          reportes={visibles}
          subtitulo={`${visibles.length} de ${(conducta ?? []).length}`}
        />
      </section>

      <ReportsDashboard
        role="auditor"
        initialReports={casos ?? VACIA}
        initialSummary={(resumenCasos ?? RESUMEN_VACIO).summary}
        initialTolerance={(resumenCasos ?? RESUMEN_VACIO).tolerance}
      />
    </div>
  );
}
