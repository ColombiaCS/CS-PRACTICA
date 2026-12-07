import {
  ErpPageHeader,
  KpiCard,
  KpiGrid,
  Panel,
  RecordLink,
  StatusBadge,
} from "@/components/erp/primitives";
import {
  ListaDeReportesDeConducta,
  ListaDeSanciones,
} from "@/components/auditor/listas-de-auditoria";
import type {
  Dossier,
  SnapshotDeCalificacion,
} from "@/lib/actions/discipline";
import type { EmployeeRatingComment } from "@/lib/types";
import {
  DIRECCION_LABEL,
  MOTIVO_LABEL,
  PERSONA_LABEL,
  ESTADO_REPORTE_LABEL,
  ESTADO_REPORTE_TONE,
  destinoDeFila,
  fechaHora,
} from "@/lib/disciplina-etiquetas";

/**
 * El expediente de una persona para el auditor: lo que se le calificó, lo que
 * se confirmó en su contra, lo que ella reportó y sus sanciones. Es la misma
 * información del expediente del panel de admin sin ningún control de acción.
 */
export default function ExpedienteDeLectura({
  dossier,
  comentarios = [],
  historial = [],
}: {
  dossier: Dossier;
  comentarios?: EmployeeRatingComment[];
  historial?: SnapshotDeCalificacion[];
}) {
  const nombre = dossier.subjectName ?? PERSONA_LABEL[dossier.subjectType];
  const hechos = dossier.reportsMade ?? [];
  const resumen = dossier.reportsMadeSummary;

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title={nombre}
        description={`Expediente de ${PERSONA_LABEL[dossier.subjectType].toLowerCase()}. Solo lectura.`}
      />

      <KpiGrid columns={4}>
        <KpiCard
          label="Reportes confirmados"
          value={dossier.reports.length}
        />
        <KpiCard
          label="Sanciones"
          value={dossier.sanctions.length}
          footnote={`${dossier.sanctions.filter((s) => s.status === "active").length} vigentes`}
        />
        <KpiCard label="Reportes que hizo" value={resumen?.total ?? 0} />
        <KpiCard
          label="Personas distintas reportadas"
          value={resumen?.personasDistintas ?? 0}
          footnote={
            resumen
              ? `${resumen.confirmados} confirmados, ${resumen.desestimados} desestimados`
              : undefined
          }
        />
      </KpiGrid>

      <Panel title="Calificaciones recibidas" subtitle="Promedio por sentido">
        {dossier.ratings.length === 0 ? (
          <p className="text-sm text-zinc-500">Sin calificaciones todavía.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {dossier.ratings.map((fila) => (
              <li
                key={fila.direction}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3"
              >
                <span className="text-[13px] text-zinc-300">
                  {DIRECCION_LABEL[fila.direction]}
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge tone={fila.average < 3 ? "red" : "gold"}>
                    {fila.average.toFixed(2)}
                  </StatusBadge>
                  <span className="text-[11px] text-zinc-500">
                    {`${fila.count} calif.`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {comentarios.length > 0 ? (
        <Panel title="Comentarios recientes" subtitle="Los últimos 20 con texto">
          <ul className="flex flex-col gap-3">
            {comentarios.map((comentario, indice) => (
              <li
                key={`${comentario.createdAt}-${indice}`}
                className="rounded-xl border border-zinc-800 bg-zinc-950 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge tone={comentario.stars <= 2 ? "red" : "gold"}>
                    {`${comentario.stars} de 5`}
                  </StatusBadge>
                  <span className="text-[11px] text-zinc-600">
                    {`${comentario.origen === "chofer" ? "Chofer" : "Cliente"} - ${fechaHora(comentario.createdAt) ?? ""}`}
                  </span>
                </div>
                <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-400">
                  {comentario.comment}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {historial.length > 0 ? (
        <Panel title="Historial del promedio" subtitle="Cada vez que se recalculó">
          <ul className="flex flex-col divide-y divide-zinc-800/60">
            {historial.slice(0, 12).map((fila) => (
              <li
                key={fila.id}
                className="flex items-center justify-between gap-3 py-2 text-[13px]"
              >
                <span className="text-zinc-400">{fechaHora(fila.createdAt)}</span>
                <span className="tabular-nums text-zinc-200">
                  {`${Number(fila.average).toFixed(2)} con ${fila.ratingCount} calificaciones`}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {dossier.reports.length > 0 ? (
        <ListaDeReportesDeConducta
          reportes={dossier.reports}
          titulo="Reportes confirmados en su contra"
        />
      ) : null}

      <ListaDeSanciones sanciones={dossier.sanctions} titulo="Sanciones de la persona" />

      {hechos.length > 0 ? (
        <Panel
          title="Lo que ha reportado"
          subtitle="Contra quién y en qué quedó. Un patrón de reportes desestimados se ve aquí."
        >
          <ul className="flex flex-col gap-3">
            {hechos.map((hecho) => (
              <li
                key={hecho.id}
                className="relative rounded-xl border border-zinc-800 bg-zinc-950 p-4 transition-colors hover:border-[#C5A55A]/40 has-[a:focus-visible]:border-[#C5A55A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <RecordLink
                    href={destinoDeFila(hecho.serviceId, hecho.subjectType, hecho.subjectId)}
                    stretched
                  >
                    {`${MOTIVO_LABEL[hecho.category] ?? hecho.category} contra ${hecho.subjectName ?? PERSONA_LABEL[hecho.subjectType]}`}
                  </RecordLink>
                  <StatusBadge tone={ESTADO_REPORTE_TONE[hecho.status]}>
                    {ESTADO_REPORTE_LABEL[hecho.status]}
                  </StatusBadge>
                </div>
                <p className="mt-2 line-clamp-2 text-[12.5px] text-zinc-500">
                  {hecho.description}
                </p>
                <span className="mt-2 block text-[11px] text-zinc-600">
                  {fechaHora(hecho.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
