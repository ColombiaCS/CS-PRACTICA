import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { ErpPageHeader } from "@/components/erp/primitives";
import CorteSemanal from "@/components/erp/corte-semanal";
import LiquidationsClient from "@/components/liquidations/liquidations-client";
import {
  getDebtSummary,
  getWeeklySummary,
} from "@/app/admin/liquidations/actions";
import { getOperationalWeekPeriod } from "@/lib/week-range";

export const dynamic = "force-dynamic";

/**
 * Hoja de corte semanal en modo lectura.
 *
 * Misma vista que la del panel de admin, sin controles de escritura: el
 * backend rechaza cualquier escritura del auditor aunque alguien llamara a las
 * acciones a mano, esto solo evita mostrar botones que no pueden funcionar.
 */
export default async function CortesAuditorPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const reference = new Date();
  const { startDate, endDate, start, end } = getOperationalWeekPeriod(reference);

  const [summary, deuda] = await Promise.all([
    optionalSource(
      getWeeklySummary(start.toISOString(), end.toISOString()),
      [],
      "el corte semanal del auditor",
    ),
    optionalSource(getDebtSummary(), null, "la deuda pendiente del auditor"),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Hoja de corte semanal"
        description={`Corte semanal del ${startDate} al ${endDate}`}
      />

      <CorteSemanal
        summary={summary ?? []}
        deuda={deuda}
        startDate={startDate}
        endDate={endDate}
        rutaBase="/auditor"
        soloLectura
      />

      <div className="border-t border-zinc-800 pt-6">
        {/* isAdmin=false: no pide el ranking (/employees/kpis), que no es del auditor. */}
        <LiquidationsClient
          isAdmin={false}
          soloLectura
          initialReference={reference.toISOString()}
        />
      </div>
    </div>
  );
}
