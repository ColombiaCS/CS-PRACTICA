import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";
import { getOperationalWeek } from "@/lib/week-range";
import { pestanaValida } from "@/lib/rutas-de-dinero";
import DineroListado from "@/components/erp/dinero-listado";
import { getDriversMoneyOverview, getMoneyOverview } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Dinero del personal: el unico listado de cortes, deudas y efectivo.
 *
 * Antes eran dos pantallas sobre la misma poblacion y la misma semana --la
 * hoja de corte y este listado-- con columnas que no cuadraban entre si. Cada
 * pestana pide solo su fuente: Choferes no necesita el dinero de las
 * empleadas, y un jefe no puede leer el de los choferes (el backend lo limita
 * a admin y auditor), asi que para el cae en Empleadas.
 */
export default async function DineroPage({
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
  if (user.rol !== "admin" && user.rol !== "jefe") redirect("/admin/dashboard");

  const semana = getOperationalWeek();
  const { start, end, tab, jefe } = await searchParams;
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;
  const puedeVerChoferes = user.rol === "admin";
  const pedida = pestanaValida(tab);
  const pestana = pedida === "choferes" && !puedeVerChoferes ? "empleadas" : pedida;

  const [filas, choferes] = await Promise.all([
    pestana === "choferes"
      ? Promise.resolve([])
      : optionalSource(
          getMoneyOverview(startDate, endDate),
          [],
          "el panel de dinero",
        ),
    pestana === "choferes"
      ? optionalSource(
          getDriversMoneyOverview(startDate, endDate),
          null,
          "el corte de choferes",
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
      esAdmin={user.rol === "admin"}
      jefeInicial={jefe}
      puedeVerChoferes={puedeVerChoferes}
    />
  );
}
