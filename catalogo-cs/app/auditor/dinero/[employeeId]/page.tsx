import { notFound, redirect } from "next/navigation";

import { getCurrentUser, isRedirectError } from "@/lib/auth";
import { getOperationalWeek } from "@/lib/week-range";
import { seccionValida } from "@/lib/rutas-de-dinero";
import DineroFicha from "@/components/erp/dinero-ficha";
import { getEmployeeMoney } from "@/app/admin/dinero/actions";

export const dynamic = "force-dynamic";

/**
 * Ficha de dinero de una persona en modo lectura. Como la del panel de admin,
 * no degrada con `optionalSource`: una ficha dibujada con ceros se leeria como
 * "no debe nada". El `catch` reemite las redirecciones de sesion caducada.
 */
export default async function FichaDineroAuditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ start?: string; end?: string; seccion?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { employeeId } = await params;
  const semana = getOperationalWeek();
  const { start, end, seccion } = await searchParams;
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;

  const detalle = await getEmployeeMoney(employeeId, startDate, endDate).catch(
    (error: unknown) => {
      if (isRedirectError(error)) throw error;
      console.error("Ficha de dinero no disponible (auditor):", error);
      return null;
    },
  );
  if (!detalle) notFound();

  return (
    <DineroFicha
      detalle={detalle}
      startDate={startDate}
      endDate={endDate}
      esAdmin={false}
      soloLectura
      rutaBase="/auditor"
      seccionInicial={seccionValida(seccion)}
    />
  );
}
