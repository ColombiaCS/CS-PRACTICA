import { redirect } from "next/navigation";

import ReportsDashboard from "@/components/employee-reports/reports-dashboard";
import {
  FiltrosPorEnlace,
  ListaDeCalificaciones,
  ListaDeReportesDeConducta,
  ListaDeSanciones,
} from "@/components/auditor/listas-de-auditoria";
import { ErpPageHeader, Panel } from "@/components/erp/primitives";
import {
  getConductReports,
  getRatings,
  getSanctions,
  type DisciplinarySanction,
  type FiltrosDeCalificaciones,
} from "@/lib/actions/discipline";
import {
  getEmployeeReportDashboard,
  getEmployeeReports,
} from "@/lib/actions/employee-reports";
import { getCurrentUser } from "@/lib/auth";
import { SANCION_LABEL } from "@/lib/disciplina-etiquetas";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

const PESTANAS = [
  { id: "clientes", etiqueta: "Quejas de clientes" },
  { id: "sanciones", etiqueta: "Sanciones y multas" },
  { id: "apelaciones", etiqueta: "Apelaciones" },
  { id: "alertas", etiqueta: "Alertas de sentimiento" },
] as const;
type Pestana = (typeof PESTANAS)[number]["id"];

const APELACIONES: Array<{
  id: NonNullable<FiltrosDeCalificaciones["appealStatus"]>;
  etiqueta: string;
}> = [
  { id: "any", etiqueta: "Todas" },
  { id: "pending", etiqueta: "Pendientes" },
  { id: "upheld", etiqueta: "Confirmadas" },
  { id: "overturned", etiqueta: "Anuladas" },
];

const TIPOS_DE_SANCION: Array<DisciplinarySanction["type"]> = [
  "fine",
  "suspension",
  "permanent_ban",
];

const VACIA = { items: [], total: 0, page: 1, limit: 20, pages: 0 };
const RESUMEN_VACIO = {
  summary: { newCases: 0, urgentCases: 0, employeesOverTolerance: 0 },
  tolerance: [],
};

/**
 * Quejas y disciplina en modo lectura: lo que los clientes reclaman, las
 * sanciones y multas, las apelaciones de calificaciones y las alertas de
 * sentimiento. Sin resolver, sancionar, revocar ni apelar.
 */
export default async function QuejasAuditorPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; tipo?: string; apelacion?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { tab, tipo, apelacion } = await searchParams;
  const pestana: Pestana =
    PESTANAS.find((item) => item.id === tab)?.id ?? "clientes";
  const tipoActivo = TIPOS_DE_SANCION.find((valor) => valor === tipo);
  const apelacionActiva =
    APELACIONES.find((item) => item.id === apelacion)?.id ?? "any";

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Quejas"
        description="Quejas de clientes, sanciones, apelaciones y alertas. Solo lectura."
      />
      <FiltrosPorEnlace
        etiqueta="Secciones de quejas"
        opciones={PESTANAS.map((item) => ({
          etiqueta: item.etiqueta,
          href: `/auditor/quejas?tab=${item.id}`,
          activa: item.id === pestana,
        }))}
      />

      {pestana === "clientes" ? <QuejasDeClientes /> : null}

      {pestana === "sanciones" ? (
        <SeccionDeSanciones tipoActivo={tipoActivo} />
      ) : null}

      {pestana === "apelaciones" ? (
        <SeccionDeApelaciones apelacionActiva={apelacionActiva} />
      ) : null}

      {pestana === "alertas" ? (
        <Panel title="Alertas de sentimiento">
          <p className="text-sm leading-relaxed text-zinc-400">
            Esta lectura todavía no tiene fuente de datos: el panel de
            administración tampoco la muestra mientras se revisa el servicio de
            alertas de clientes. Cuando exista, aparecerá aquí en solo lectura.
          </p>
        </Panel>
      ) : null}
    </div>
  );
}

async function QuejasDeClientes() {
  const [conducta, casos, resumen] = await Promise.all([
    optionalSource(getConductReports(), [], "quejas de clientes del auditor"),
    optionalSource(
      getEmployeeReports({ page: 1, limit: 20, origin: "cliente" }),
      VACIA,
      "quejas de clientes del auditor",
    ),
    optionalSource(
      getEmployeeReportDashboard(),
      RESUMEN_VACIO,
      "quejas de clientes del auditor",
    ),
  ]);
  const deClientes = (conducta ?? []).filter(
    (reporte) => reporte.reporterType === "client",
  );

  return (
    <div className="flex flex-col gap-10">
      <ListaDeReportesDeConducta
        reportes={deClientes}
        titulo="Reportes de conducta de clientes"
        subtitulo={`${deClientes.length} reportes levantados por clientes`}
      />
      <ReportsDashboard
        role="auditor"
        title="Reportes de clientes sobre modelos"
        initialFilters={{ page: 1, limit: 20, origin: "cliente" }}
        initialReports={casos ?? VACIA}
        initialSummary={(resumen ?? RESUMEN_VACIO).summary}
        initialTolerance={(resumen ?? RESUMEN_VACIO).tolerance}
      />
    </div>
  );
}

async function SeccionDeSanciones({
  tipoActivo,
}: {
  tipoActivo?: DisciplinarySanction["type"];
}) {
  const sanciones = await optionalSource(
    getSanctions(),
    [],
    "sanciones del auditor",
  );
  const visibles = (sanciones ?? []).filter(
    (sancion) => !tipoActivo || sancion.type === tipoActivo,
  );
  return (
    <>
      <FiltrosPorEnlace
        etiqueta="Tipo de sanción"
        opciones={[
          {
            etiqueta: "Todas",
            href: "/auditor/quejas?tab=sanciones",
            activa: !tipoActivo,
          },
          ...TIPOS_DE_SANCION.map((valor) => ({
            etiqueta: SANCION_LABEL[valor],
            href: `/auditor/quejas?tab=sanciones&tipo=${valor}`,
            activa: tipoActivo === valor,
          })),
        ]}
      />
      <ListaDeSanciones sanciones={visibles} />
    </>
  );
}

async function SeccionDeApelaciones({
  apelacionActiva,
}: {
  apelacionActiva: NonNullable<FiltrosDeCalificaciones["appealStatus"]>;
}) {
  const pagina = await optionalSource(
    getRatings({ appealStatus: apelacionActiva, limit: 100 }),
    { items: [], total: 0 },
    "apelaciones del auditor",
  );
  return (
    <>
      <FiltrosPorEnlace
        etiqueta="Estado de la apelación"
        opciones={APELACIONES.map((item) => ({
          etiqueta: item.etiqueta,
          href: `/auditor/quejas?tab=apelaciones&apelacion=${item.id}`,
          activa: item.id === apelacionActiva,
        }))}
      />
      <ListaDeCalificaciones
        calificaciones={pagina.items}
        titulo="Apelaciones de calificaciones"
        subtitulo={`${pagina.total} en total${pagina.total > pagina.items.length ? `, se muestran las ${pagina.items.length} más recientes` : ""}`}
      />
    </>
  );
}
