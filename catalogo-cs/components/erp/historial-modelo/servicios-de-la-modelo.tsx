"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import {
  CONTROL_INTERNO,
  ENLACE_ESTIRADO,
  FILA_CLICABLE,
  Panel,
  StatusBadge,
  codigoServicio,
} from "@/components/erp/primitives";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/calculations";
import type { EmployeeHistory } from "@/lib/types";

import { ESTADO_SERVICIO, ESTADO_VIAJE, METODO_PAGO, fechaCorta, hora } from "@/components/erp/ficha/formato";

type Servicio = EmployeeHistory["servicios"][number];

const FILTROS: Array<{ id: string; label: string; cumple: (s: Servicio) => boolean }> = [
  { id: "todos", label: "Todos", cumple: () => true },
  { id: "finalizado", label: "Completados", cumple: (s) => s.estado === "finalizado" },
  { id: "cancelado", label: "Cancelados", cumple: (s) => s.estado === "cancelado" },
  {
    id: "abiertos",
    label: "Abiertos",
    cumple: (s) => ["pendiente", "agendado", "en_curso"].includes(s.estado),
  },
  { id: "manual", label: "A mano", cumple: (s) => s.registroManual },
  { id: "grupal", label: "Grupales", cumple: (s) => s.tipo === "grupal" },
];

/** Cuantas filas se pintan antes de pedir "Ver más". */
const PAGINA = 25;

/**
 * Cada servicio con su cliente, sus viajes (con que chofer, o si fue en Uber) y,
 * si se cayo, por que y quien lo cancelo. Es una lista y no una tabla: en el
 * telefono cada servicio necesita tres lineas y una tabla de ocho columnas solo
 * se leeria con scroll lateral.
 */
export default function ServiciosDeLaModelo({
  servicios,
  total,
}: {
  servicios: EmployeeHistory["servicios"];
  total: number;
}) {
  const [filtro, setFiltro] = useState("todos");
  const [visibles, setVisibles] = useState(PAGINA);

  const conteos = useMemo(
    () => Object.fromEntries(FILTROS.map((f) => [f.id, servicios.filter(f.cumple).length])),
    [servicios],
  );
  const lista = useMemo(
    () => servicios.filter((FILTROS.find((f) => f.id === filtro) ?? FILTROS[0]).cumple),
    [servicios, filtro],
  );

  return (
    <Panel
      title="Servicios"
      subtitle={
        total > servicios.length
          ? `Los ${servicios.length} más recientes de ${total}`
          : `${servicios.length} en total`
      }
      flush
      action={
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar servicios">
          {FILTROS.filter((f) => f.id === "todos" || conteos[f.id] > 0).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => {
                setFiltro(f.id);
                setVisibles(PAGINA);
              }}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                filtro === f.id
                  ? "border-[#C5A55A] bg-[#C5A55A] text-black"
                  : "border-zinc-800 text-zinc-400 hover:border-[#C5A55A]/50 hover:text-zinc-200",
              )}
            >
              {f.label} <span className="tabular-nums opacity-70">{conteos[f.id]}</span>
            </button>
          ))}
        </div>
      }
    >
      {lista.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">
          No hay servicios en este filtro.
        </p>
      ) : (
        <ul className="flex flex-col">
          {lista.slice(0, visibles).map((s) => {
            const estado = ESTADO_SERVICIO[s.estado] ?? { label: s.estado, tone: "zinc" as const };
            return (
              <li
                key={s.id}
                className={`flex flex-col gap-1.5 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5 ${FILA_CLICABLE}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <Link
                      href={`/admin/services/${s.id}`}
                      className={`font-mono text-[12px] text-[#C5A55A] hover:underline ${ENLACE_ESTIRADO}`}
                    >
                      {codigoServicio(s.id)}
                    </Link>
                    <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>
                    {s.registroManual ? <StatusBadge tone="zinc">A mano</StatusBadge> : null}
                    {s.tipo === "grupal" ? (
                      <StatusBadge tone="gold">
                        {s.comoParticipante ? "Grupal, participante" : "Grupal"}
                      </StatusBadge>
                    ) : null}
                  </div>
                  <span className="font-heading text-[15px] font-semibold tabular-nums text-white">
                    {s.total !== null ? formatCurrency(s.total) : "Sin total"}
                  </span>
                </div>

                <p className="text-[13px] text-zinc-300">
                  {fechaCorta(s.fecha)}, {hora(s.fecha)}
                  {" · "}
                  {s.clienteId ? (
                    <Link
                      href={`/admin/clientes/${s.clienteId}`}
                      className={`${CONTROL_INTERNO} underline decoration-zinc-700 underline-offset-4 hover:text-[#C5A55A]`}
                    >
                      {s.cliente ?? "Cliente sin nombre"}
                    </Link>
                  ) : (
                    (s.cliente ?? "Cliente sin nombre")
                  )}
                  {s.lugar ? ` · ${s.lugar}` : ""}
                </p>

                <p className="text-[12px] text-zinc-500">
                  {s.horas !== null ? `${s.horas} h` : "Duración sin registrar"}
                  {" · "}
                  {METODO_PAGO[s.metodoPago] ?? s.metodoPago}
                  {s.calificacion !== null ? ` · calificación ${s.calificacion.toFixed(1)}` : ""}
                </p>

                {s.viajes.length > 0 ? (
                  <p className="text-[12px] text-zinc-400">
                    {s.viajes
                      .map(
                        (v) =>
                          `${v.tipo === "ida" ? "Ida" : "Regreso"} ${
                            v.chofer ?? v.externo ? `con ${v.chofer ?? v.externo}` : "sin chofer"
                          } (${ESTADO_VIAJE[v.estado] ?? v.estado})`,
                      )
                      .join(" · ")}
                  </p>
                ) : null}

                {s.estado === "cancelado" ? (
                  <p className="text-[12px] text-red-300/90">
                    {s.motivoCancelacion ?? "Sin motivo anotado"}
                    {s.notaCancelacion ? ` · ${s.notaCancelacion}` : ""}
                    {s.canceladoPor ? ` · lo canceló ${s.canceladoPor}` : ""}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {lista.length > visibles ? (
        <button
          type="button"
          onClick={() => setVisibles((n) => n + PAGINA)}
          className="border-t border-zinc-800 px-5 py-3 text-[12px] font-semibold text-[#C5A55A] hover:bg-[#C5A55A]/5"
        >
          Ver {Math.min(PAGINA, lista.length - visibles)} más
        </button>
      ) : null}
    </Panel>
  );
}
