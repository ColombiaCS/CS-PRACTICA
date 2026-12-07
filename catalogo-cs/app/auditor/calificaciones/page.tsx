import { redirect } from "next/navigation";

import {
  FiltrosPorEnlace,
  ListaDeCalificaciones,
  ListaDePromedios,
} from "@/components/auditor/listas-de-auditoria";
import { ErpPageHeader } from "@/components/erp/primitives";
import {
  getRatings,
  getRatingsOverview,
  type RatingDirection,
} from "@/lib/actions/discipline";
import { getCurrentUser } from "@/lib/auth";
import { DIRECCION_LABEL } from "@/lib/disciplina-etiquetas";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

const DIRECCIONES = Object.keys(DIRECCION_LABEL) as RatingDirection[];

/**
 * Todas las calificaciones del sistema, en los cuatro sentidos (cliente a
 * modelo, modelo a cliente, chofer a modelo y modelo a chofer): promedio por
 * persona y las más recientes, con el estado de sus apelaciones.
 */
export default async function CalificacionesAuditorPage({
  searchParams,
}: {
  searchParams: Promise<{ direccion?: string; bajas?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");

  const { direccion, bajas } = await searchParams;
  const direccionActiva = DIRECCIONES.find((valor) => valor === direccion);
  const soloBajas = bajas === "1";

  const [promedios, recientes] = await Promise.all([
    optionalSource(
      getRatingsOverview(direccionActiva),
      [],
      "promedios de calificaciones del auditor",
    ),
    optionalSource(
      getRatings({
        direction: direccionActiva,
        maxStars: soloBajas ? 2 : undefined,
        limit: 50,
      }),
      { items: [], total: 0 },
      "calificaciones del auditor",
    ),
  ]);

  const href = (nuevaDireccion?: string, nuevasBajas = soloBajas) => {
    const params = new URLSearchParams();
    if (nuevaDireccion) params.set("direccion", nuevaDireccion);
    if (nuevasBajas) params.set("bajas", "1");
    const texto = params.toString();
    return texto
      ? `/auditor/calificaciones?${texto}`
      : "/auditor/calificaciones";
  };

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Calificaciones"
        description="Calificaciones entre clientes, modelos y choferes, con sus apelaciones. Solo lectura."
      />
      <FiltrosPorEnlace
        etiqueta="Sentido de la calificación"
        opciones={[
          { etiqueta: "Todos", href: href(undefined), activa: !direccionActiva },
          ...DIRECCIONES.map((valor) => ({
            etiqueta: DIRECCION_LABEL[valor],
            href: href(valor),
            activa: direccionActiva === valor,
          })),
        ]}
      />
      <ListaDePromedios promedios={promedios ?? []} />
      <FiltrosPorEnlace
        etiqueta="Calificaciones recientes"
        opciones={[
          {
            etiqueta: "Todas",
            href: href(direccionActiva, false),
            activa: !soloBajas,
          },
          {
            etiqueta: "Solo 1 y 2 estrellas",
            href: href(direccionActiva, true),
            activa: soloBajas,
          },
        ]}
      />
      <ListaDeCalificaciones
        calificaciones={recientes.items}
        titulo="Calificaciones recientes"
        subtitulo={`${recientes.total} en total${recientes.total > recientes.items.length ? `, se muestran las ${recientes.items.length} más recientes` : ""}`}
      />
    </div>
  );
}
