import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getOperationalWeek } from "@/lib/week-range";
import DineroListado from "@/components/erp/dinero-listado";
import { getMoneyOverview } from "@/app/admin/dinero/actions";

export const dynamic = "force-dynamic";

/** Panel de dinero del personal en modo lectura. */
export default async function DineroAuditorPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const semana = getOperationalWeek();
  const { start, end } = await searchParams;
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;

  const filas = await optionalSource(
    getMoneyOverview(startDate, endDate),
    [],
    "el panel de dinero del auditor",
  );

  return (
    <DineroListado
      filas={filas ?? []}
      startDate={startDate}
      endDate={endDate}
      esAdmin={false}
      soloLectura
      rutaBase="/auditor"
    />
  );
}
