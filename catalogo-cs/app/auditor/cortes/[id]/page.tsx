import { notFound, redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getLiquidationReport } from "@/app/admin/liquidations/actions";
import { getOperationalDateRange, getOperationalWeek } from "@/lib/week-range";
import LiquidacionEmpleada from "@/components/erp/liquidacion-empleada";

export const dynamic = "force-dynamic";

/**
 * Corte de una empleada en modo lectura. Igual que el del panel de admin pero
 * sin comprobantes de transferencia: quedaron fuera del perfil de auditor.
 */
export default async function CorteAuditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const [{ id }, { start, end }] = await Promise.all([params, searchParams]);
  const semana = getOperationalWeek();
  const startDate = start ?? semana.startDate;
  const endDate = end ?? semana.endDate;
  let period;
  try {
    period = getOperationalDateRange(startDate, endDate);
  } catch {
    notFound();
  }

  const report = await optionalSource(
    getLiquidationReport(period.start.toISOString(), period.end.toISOString(), id),
    null,
    "el corte de la empleada (auditor)",
  );
  if (!report) notFound();

  return (
    <LiquidacionEmpleada
      report={report}
      startDate={startDate}
      endDate={endDate}
      soloLectura
      rutaBase="/auditor"
    />
  );
}
