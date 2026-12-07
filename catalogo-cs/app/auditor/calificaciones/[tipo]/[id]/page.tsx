import { notFound, redirect } from "next/navigation";

import ExpedienteDeLectura from "@/components/auditor/expediente-de-lectura";
import {
  getDossier,
  getEmployeeRatingComments,
  getEmployeeRatingHistory,
  type PersonType,
} from "@/lib/actions/discipline";
import { getCurrentUser } from "@/lib/auth";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

const TIPOS: PersonType[] = ["employee", "driver", "client", "boss"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Expediente de una persona en modo lectura: promedios, reportes confirmados,
 * lo que reportó, sanciones y, si es una modelo, comentarios e historial de su
 * promedio. No hay sanciones ni apelaciones que decidir desde aquí.
 */
export default async function ExpedienteAuditorPage({
  params,
}: {
  params: Promise<{ tipo: string; id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { tipo, id } = await params;
  const subjectType = TIPOS.find((valor) => valor === tipo);
  if (!subjectType || !UUID.test(id)) notFound();

  const dossier = await optionalSource(
    getDossier(subjectType, id),
    null,
    "el expediente del auditor",
  );
  if (!dossier) notFound();

  const [comentarios, historial] =
    subjectType === "employee"
      ? await Promise.all([
          optionalSource(
            getEmployeeRatingComments(id),
            [],
            "comentarios del auditor",
          ),
          optionalSource(
            getEmployeeRatingHistory(id),
            [],
            "historial del auditor",
          ),
        ])
      : [[], []];

  return (
    <ExpedienteDeLectura
      dossier={dossier}
      comentarios={comentarios ?? []}
      historial={historial ?? []}
    />
  );
}
