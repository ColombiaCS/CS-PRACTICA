import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getDriverSettlements } from "@/app/admin/transport/actions";
import { getOperationalWeek } from "@/lib/week-range";
import DriverSettlementsClient from "@/components/erp/driver-settlements-client";

/**
 * Cortes de choferes.
 *
 * Solo el administrador: el backend limita `transport-operations/driver-settlements`
 * a ese rol, y dejar entrar al jefe hacia que la llamada fallara y la pagina
 * mostrara la pantalla de error. Quien no es admin vuelve al Centro de Mando; si
 * la fuente cae, la tabla sale vacia en vez de tumbar la pantalla.
 */
export default async function DriverSettlementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol !== "admin") redirect("/admin/dashboard");

  const { startDate, endDate } = getOperationalWeek();
  const trips = await optionalSource(
    getDriverSettlements(startDate, endDate),
    [],
    "los cortes de choferes",
  );

  return (
    <DriverSettlementsClient
      trips={trips ?? []}
      startDate={startDate}
      endDate={endDate}
      canSettle
    />
  );
}
