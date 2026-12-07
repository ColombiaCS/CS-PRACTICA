import { notFound, redirect } from "next/navigation";

import CasoDelServicioPanel from "@/components/erp/caso-del-servicio";
import { getCasoDelServicio } from "@/lib/actions/discipline";
import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

/**
 * El caso de un servicio para el auditor: los reportes y calificaciones de esa
 * noche, juntos y sin botones de cierre ni de decision.
 */
export default async function CasoAuditorPage({
  params,
}: {
  params: Promise<{ servicioId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { servicioId } = await params;
  const caso = await optionalSource(
    getCasoDelServicio(servicioId),
    null,
    "el caso del servicio del auditor",
  );
  if (!caso) notFound();

  return <CasoDelServicioPanel caso={caso} soloLectura />;
}
