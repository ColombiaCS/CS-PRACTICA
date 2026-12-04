import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getOperationalWeek } from "@/lib/week-range";
import { pestanaValida } from "@/lib/rutas-de-dinero";
import DineroListado from "@/components/erp/dinero-listado";
import {
  getDriversMoneyOverview,
  getMoneyOverview,
} from "@/app/admin/dinero/actions";

export const dynamic = "force-dynamic";

/**
 * Dinero del personal en modo lectura: el mismo listado que el del panel de
 * admin, sin controles de escritura. Los jefes llegan sin nombre y la pestana
 * Equipos los rotula "Equipo 1", "Equipo 2".
 */
export default async function DineroAuditorPage({
  searchParams,
}: {
  searchParams: Promise<{
    start?: string;
    end?: string;
    tab?: string;
    jefe?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const semana = getOperationalWeek();
  const { start, end, tab, jefe } = await searchParams;
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;
  const pestana = pestanaValida(tab);

  const [filas, choferes] = await Promise.all([
    pestana === "choferes"
      ? Promise.resolve([])
      : optionalSource(
          getMoneyOverview(startDate, endDate),
          [],
          "el panel de dinero del auditor",
        ),
    pestana === "choferes"
      ? optionalSource(
          getDriversMoneyOverview(startDate, endDate),
          null,
          "el corte de choferes del auditor",
        )
      : Promise.resolve(null),
  ]);

  return (
    <DineroListado
      pestana={pestana}
      filas={filas ?? []}
      choferes={choferes}
      startDate={startDate}
      endDate={endDate}
      esAdmin={false}
      soloLectura
      rutaBase="/auditor"
      jefeInicial={jefe}
    />
  );
}
