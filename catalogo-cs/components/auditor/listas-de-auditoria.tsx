import Link from "next/link";
import type { ReactNode } from "react";

import {
  FILA_CLICABLE,
  Panel,
  RecordLink,
  StatusBadge,
  TARJETA_CLICABLE,
  ErpTable,
  Td,
  Th,
} from "@/components/erp/primitives";
import type {
  CalificacionRegistrada,
  ConductReport,
  DisciplinarySanction,
  PromedioDePersona,
} from "@/lib/actions/discipline";
import {
  APELACION_LABEL,
  APELACION_TONE,
  DIRECCION_LABEL,
  ESTADO_REPORTE_LABEL,
  ESTADO_REPORTE_TONE,
  MOTIVO_LABEL,
  PERSONA_LABEL,
  PRIORIDAD_TONE,
  SANCION_ESTADO_LABEL,
  SANCION_ESTADO_TONE,
  SANCION_LABEL,
  destinoDeFila,
  fechaHora,
  nombreOTipo,
  rutasDeAuditoria,
} from "@/lib/disciplina-etiquetas";
import { formatCurrency } from "@/lib/calculations";

/*
 * Listas de solo lectura del area del auditor. Ninguna lleva botones de accion:
 * cada fila es un unico enlace estirado hacia el detalle del auditor (el caso
 * del servicio si lo hay; si no, el expediente de la persona). El backend
 * impone la solo lectura; aqui no hay controles que ocultar.
 */

export type OpcionDeFiltro = { etiqueta: string; href: string; activa: boolean };

/** Fichas de filtro que navegan por la URL, sin estado en el cliente. */
export function FiltrosPorEnlace({
  etiqueta,
  opciones,
}: {
  etiqueta: string;
  opciones: OpcionDeFiltro[];
}) {
  return (
    <nav aria-label={etiqueta} className="flex flex-wrap gap-2">
      {opciones.map((opcion) => (
        <Link
          key={opcion.href}
          href={opcion.href}
          aria-current={opcion.activa ? "page" : undefined}
          className={
            opcion.activa
              ? "rounded-xl border border-[#C5A55A]/50 bg-[#C5A55A]/10 px-4 py-2.5 text-[12px] font-semibold text-[#C5A55A]"
              : "rounded-xl border border-zinc-800 px-4 py-2.5 text-[12px] text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
          }
        >
          {opcion.etiqueta}
        </Link>
      ))}
    </nav>
  );
}

function VacioDeLista({ texto }: { texto: string }) {
  return <p className="py-8 text-center text-sm text-zinc-500">{texto}</p>;
}

/** Tabla en pantallas anchas y tarjetas en movil, con la misma informacion. */
function TablaOTarjetas({
  encabezados,
  filas,
}: {
  encabezados: string[];
  filas: Array<{
    clave: string;
    celdas: ReactNode[];
    tarjeta: ReactNode;
  }>;
}) {
  return (
    <>
      <div className="hidden md:block">
        <ErpTable>
          <thead>
            <tr>
              {encabezados.map((encabezado) => (
                <Th key={encabezado}>{encabezado}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((fila) => (
              <tr key={fila.clave} className={FILA_CLICABLE}>
                {fila.celdas.map((celda, indice) => (
                  <Td key={indice}>{celda}</Td>
                ))}
              </tr>
            ))}
          </tbody>
        </ErpTable>
      </div>
      <ul className="flex flex-col gap-3 p-4 md:hidden">
        {filas.map((fila) => (
          <li
            key={fila.clave}
            className={`rounded-xl border border-zinc-800 bg-zinc-950 p-4 ${TARJETA_CLICABLE}`}
          >
            {fila.tarjeta}
          </li>
        ))}
      </ul>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Reportes de conducta                                                        */
/* -------------------------------------------------------------------------- */

export function ListaDeReportesDeConducta({
  reportes,
  titulo = "Reportes de conducta",
  subtitulo,
}: {
  reportes: ConductReport[];
  titulo?: string;
  subtitulo?: string;
}) {
  return (
    <Panel title={titulo} subtitle={subtitulo} flush>
      {reportes.length === 0 ? (
        <VacioDeLista texto="No hay reportes con este filtro." />
      ) : (
        <TablaOTarjetas
          encabezados={[
            "Fecha",
            "Quien reporta",
            "Contra",
            "Motivo",
            "Prioridad",
            "Estado",
          ]}
          filas={reportes.map((reporte) => {
            const destino = destinoDeFila(
              reporte.serviceId,
              reporte.subjectType,
              reporte.subjectId,
            );
            const quien = nombreOTipo(reporte.reporterName, reporte.reporterType);
            const contra = nombreOTipo(reporte.subjectName, reporte.subjectType);
            const motivo =
              MOTIVO_LABEL[reporte.category] ??
              reporte.category.replaceAll("_", " ");
            return {
              clave: reporte.id,
              celdas: [
                <RecordLink key="f" href={destino} stretched>
                  {fechaHora(reporte.createdAt) ?? "Sin fecha"}
                </RecordLink>,
                <span key="q">
                  {quien}
                  <span className="block text-[11px] text-zinc-500">
                    {PERSONA_LABEL[reporte.reporterType]}
                  </span>
                </span>,
                <span key="c">
                  {contra}
                  <span className="block text-[11px] text-zinc-500">
                    {PERSONA_LABEL[reporte.subjectType]}
                  </span>
                </span>,
                motivo,
                <StatusBadge key="p" tone={PRIORIDAD_TONE[reporte.priority]}>
                  {reporte.priority}
                </StatusBadge>,
                <EstadoDeReporte key="e" reporte={reporte} />,
              ],
              tarjeta: (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <RecordLink href={destino} stretched>
                      {motivo}
                    </RecordLink>
                    <StatusBadge tone={PRIORIDAD_TONE[reporte.priority]}>
                      {reporte.priority}
                    </StatusBadge>
                  </div>
                  <p className="text-[12px] text-zinc-400">
                    {`${quien} contra ${contra}`}
                  </p>
                  <p className="line-clamp-2 text-[12.5px] text-zinc-500">
                    {reporte.description}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <EstadoDeReporte reporte={reporte} />
                    <span className="text-[11px] text-zinc-600">
                      {fechaHora(reporte.createdAt)}
                    </span>
                  </div>
                </div>
              ),
            };
          })}
        />
      )}
    </Panel>
  );
}

function EstadoDeReporte({ reporte }: { reporte: ConductReport }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={ESTADO_REPORTE_TONE[reporte.status]}>
        {ESTADO_REPORTE_LABEL[reporte.status]}
      </StatusBadge>
      {reporte.outcome ? (
        <StatusBadge tone={reporte.outcome === "confirmado" ? "green" : "zinc"}>
          {reporte.outcome === "confirmado" ? "Confirmado" : "No sustentado"}
        </StatusBadge>
      ) : null}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Sanciones y multas                                                          */
/* -------------------------------------------------------------------------- */

export function ListaDeSanciones({
  sanciones,
  titulo = "Sanciones y multas",
}: {
  sanciones: DisciplinarySanction[];
  titulo?: string;
}) {
  return (
    <Panel title={titulo} flush>
      {sanciones.length === 0 ? (
        <VacioDeLista texto="No hay sanciones registradas." />
      ) : (
        <TablaOTarjetas
          encabezados={["Fecha", "Persona", "Tipo", "Importe", "Estado", "Motivo"]}
          filas={sanciones.map((sancion) => {
            const destino = rutasDeAuditoria.expediente(
              sancion.subjectType,
              sancion.subjectId,
            );
            const persona = nombreOTipo(sancion.subjectName, sancion.subjectType);
            const importe =
              sancion.type === "fine" && sancion.fineAmount != null
                ? formatCurrency(Number(sancion.fineAmount))
                : null;
            return {
              clave: sancion.id,
              celdas: [
                <RecordLink key="f" href={destino} stretched>
                  {fechaHora(sancion.createdAt) ?? "Sin fecha"}
                </RecordLink>,
                <span key="p">
                  {persona}
                  <span className="block text-[11px] text-zinc-500">
                    {PERSONA_LABEL[sancion.subjectType]}
                  </span>
                </span>,
                SANCION_LABEL[sancion.type],
                importe ?? <span key="i" className="text-zinc-600">-</span>,
                <StatusBadge key="e" tone={SANCION_ESTADO_TONE[sancion.status]}>
                  {SANCION_ESTADO_LABEL[sancion.status]}
                </StatusBadge>,
                <span key="m" className="line-clamp-2 max-w-xs text-zinc-400">
                  {sancion.reason}
                </span>,
              ],
              tarjeta: (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <RecordLink href={destino} stretched>
                      {persona}
                    </RecordLink>
                    <StatusBadge tone={SANCION_ESTADO_TONE[sancion.status]}>
                      {SANCION_ESTADO_LABEL[sancion.status]}
                    </StatusBadge>
                  </div>
                  <p className="text-[12px] text-zinc-400">
                    {`${SANCION_LABEL[sancion.type]}${importe ? ` - ${importe}` : ""}`}
                  </p>
                  <p className="line-clamp-2 text-[12.5px] text-zinc-500">
                    {sancion.reason}
                  </p>
                  <span className="text-[11px] text-zinc-600">
                    {fechaHora(sancion.createdAt)}
                  </span>
                </div>
              ),
            };
          })}
        />
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Calificaciones                                                              */
/* -------------------------------------------------------------------------- */

function Estrellas({ valor }: { valor: number }) {
  return (
    <StatusBadge tone={valor <= 2 ? "red" : "gold"}>{`${valor} de 5`}</StatusBadge>
  );
}

export function ListaDeCalificaciones({
  calificaciones,
  titulo = "Calificaciones",
  subtitulo,
}: {
  calificaciones: CalificacionRegistrada[];
  titulo?: string;
  subtitulo?: string;
}) {
  return (
    <Panel title={titulo} subtitle={subtitulo} flush>
      {calificaciones.length === 0 ? (
        <VacioDeLista texto="No hay calificaciones con este filtro." />
      ) : (
        <TablaOTarjetas
          encabezados={[
            "Fecha",
            "Sentido",
            "Califica",
            "Recibe",
            "Estrellas",
            "Apelación",
            "Comentario",
          ]}
          filas={calificaciones.map((rating) => {
            const destino = rating.serviceId
              ? rutasDeAuditoria.caso(rating.serviceId)
              : rating.calificadoId && rating.calificadoTipo
                ? rutasDeAuditoria.expediente(
                    rating.calificadoTipo,
                    rating.calificadoId,
                  )
                : null;
            const fecha = fechaHora(rating.createdAt) ?? "Sin fecha";
            const apelacion = (
              <StatusBadge tone={APELACION_TONE[rating.appealStatus] ?? "zinc"}>
                {APELACION_LABEL[rating.appealStatus] ?? rating.appealStatus}
              </StatusBadge>
            );
            return {
              clave: rating.id,
              celdas: [
                destino ? (
                  <RecordLink key="f" href={destino} stretched>
                    {fecha}
                  </RecordLink>
                ) : (
                  fecha
                ),
                DIRECCION_LABEL[rating.direction],
                rating.calificador ?? "-",
                rating.calificado ?? "-",
                <Estrellas key="s" valor={rating.stars} />,
                apelacion,
                <span key="c" className="line-clamp-2 max-w-xs text-zinc-400">
                  {rating.comment ?? "Sin comentario"}
                </span>,
              ],
              tarjeta: (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    {destino ? (
                      <RecordLink href={destino} stretched>
                        {DIRECCION_LABEL[rating.direction]}
                      </RecordLink>
                    ) : (
                      <span className="font-semibold text-white">
                        {DIRECCION_LABEL[rating.direction]}
                      </span>
                    )}
                    <Estrellas valor={rating.stars} />
                  </div>
                  <p className="text-[12px] text-zinc-400">
                    {`${rating.calificador ?? "-"} a ${rating.calificado ?? "-"}`}
                  </p>
                  <p className="line-clamp-2 text-[12.5px] text-zinc-500">
                    {rating.comment ?? "Sin comentario"}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    {apelacion}
                    <span className="text-[11px] text-zinc-600">{fecha}</span>
                  </div>
                </div>
              ),
            };
          })}
        />
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Promedios por persona                                                       */
/* -------------------------------------------------------------------------- */

export function ListaDePromedios({ promedios }: { promedios: PromedioDePersona[] }) {
  return (
    <Panel
      title="Promedio por persona"
      subtitle="Sin contar las apelaciones pendientes ni las anuladas, igual que el expediente. De menor a mayor."
      flush
    >
      {promedios.length === 0 ? (
        <VacioDeLista texto="Todavía no hay calificaciones." />
      ) : (
        <TablaOTarjetas
          encabezados={["Persona", "Sentido", "Promedio", "Calificaciones", "Bajas", "Apelaciones"]}
          filas={promedios.map((fila) => {
            const destino = rutasDeAuditoria.expediente(
              fila.subjectType,
              fila.subjectId,
            );
            const nombre = fila.nombre ?? PERSONA_LABEL[fila.subjectType];
            const promedio = fila.average.toFixed(2);
            return {
              clave: `${fila.direction}-${fila.subjectId}`,
              celdas: [
                <RecordLink key="n" href={destino} stretched>
                  {nombre}
                </RecordLink>,
                DIRECCION_LABEL[fila.direction],
                <StatusBadge key="p" tone={fila.average < 3 ? "red" : "gold"}>
                  {promedio}
                </StatusBadge>,
                fila.count,
                fila.lowCount,
                fila.pendingAppeals > 0 ? (
                  <StatusBadge key="a" tone="gold">
                    {`${fila.pendingAppeals} pendiente${fila.pendingAppeals === 1 ? "" : "s"}`}
                  </StatusBadge>
                ) : (
                  <span key="a" className="text-zinc-600">-</span>
                ),
              ],
              tarjeta: (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <RecordLink href={destino} stretched>
                      {nombre}
                    </RecordLink>
                    <StatusBadge tone={fila.average < 3 ? "red" : "gold"}>
                      {promedio}
                    </StatusBadge>
                  </div>
                  <p className="text-[12px] text-zinc-400">
                    {DIRECCION_LABEL[fila.direction]}
                  </p>
                  <p className="text-[11px] text-zinc-600">
                    {`${fila.count} calificaciones - ${fila.lowCount} bajas${
                      fila.pendingAppeals > 0
                        ? ` - ${fila.pendingAppeals} apelaciones pendientes`
                        : ""
                    }`}
                  </p>
                </div>
              ),
            };
          })}
        />
      )}
    </Panel>
  );
}
