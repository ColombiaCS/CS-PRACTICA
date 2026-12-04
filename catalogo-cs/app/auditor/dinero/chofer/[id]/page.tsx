import { notFound, redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getOperationalWeek } from "@/lib/week-range";
import DineroChofer from "@/components/erp/dinero-chofer";
import { getDriversMoneyOverview } from "@/app/admin/dinero/actions";
import { getDriverReport } from "@/app/admin/liquidations/actions";

export const dynamic = "force-dynamic";

/**
 * Dinero de un chofer en modo lectura. El auditor no tiene el perfil del
 * chofer del panel de admin, asi que su ficha de dinero cuelga de aqui; es el
 * mismo componente, sin los botones de pagar y reabrir.
 */
export default async function DineroChoferAuditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { id } = await params;
  const semana = getOperationalWeek();
  const { start, end } = await searchParams;
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;

  const [reporte, resumen] = await Promise.all([
    optionalSource(
      getDriverReport(startDate, endDate, id),
      null,
      "el corte del chofer (auditor)",
    ),
    optionalSource(
      getDriversMoneyOverview(startDate, endDate),
      null,
      "el corte de choferes (auditor)",
    ),
  ]);
  if (!reporte) notFound();

  return (
    <DineroChofer
      fila={resumen?.drivers.find((item) => item.driverId === id) ?? null}
      reporte={reporte}
      startDate={startDate}
      endDate={endDate}
      esAdmin={false}
      soloLectura
      rutaBase="/auditor"
    />
  );
}
