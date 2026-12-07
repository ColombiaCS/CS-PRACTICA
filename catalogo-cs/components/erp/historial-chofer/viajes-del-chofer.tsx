"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import {
  ENLACE_ESTIRADO,
  FILA_CLICABLE,
  Panel,
  StatusBadge,
  codigoServicio,
  type BadgeTone,
} from "@/components/erp/primitives";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/calculations";
import type { DriverHistory } from "@/lib/types";

import { ESTADO_VIAJE, fechaCorta, hora } from "@/components/erp/ficha/formato";

type Viaje = DriverHistory["viajes"][number];

const TONO: Record<string, BadgeTone> = {
  finalizado: "green",
  cancelado: "red",
  rechazado: "red",
  notificado: "amber",
};

const FILTROS: Array<{ id: string; label: string; cumple: (v: Viaje) => boolean }> = [
  { id: "todos", label: "Todos", cumple: () => true },
  { id: "finalizado", label: "Completados", cumple: (v) => v.estado === "finalizado" && !v.seLoQuitaron },
  { id: "cancelado", label: "Cancelados", cumple: (v) => v.estado === "cancelado" },
  { id: "quitados", label: "Se los quitaron", cumple: (v) => v.seLoQuitaron },
];

const PAGINA = 25;

/** Cada viaje con la modelo, la zona, lo que tardo en aceptar y lo que cobro. */
export default function ViajesDelChofer({ viajes, total }: { viajes: Viaje[]; total: number }) {
  const [filtro, setFiltro] = useState("todos");
  const [visibles, setVisibles] = useState(PAGINA);

  const conteos = useMemo(
    () => Object.fromEntries(FILTROS.map((f) => [f.id, viajes.filter(f.cumple).length])),
    [viajes],
  );
  const lista = useMemo(
    () => viajes.filter((FILTROS.find((f) => f.id === filtro) ?? FILTROS[0]).cumple),
    [viajes, filtro],
  );

  return (
    <Panel
      title="Viajes"
      subtitle={total > viajes.length ? `Los ${viajes.length} más recientes de ${total}` : `${viajes.length} en total`}
      flush
      action={
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar viajes">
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
        <p className="px-5 py-8 text-center text-sm text-zinc-500">No hay viajes en este filtro.</p>
      ) : (
        <ul className="flex flex-col">
          {lista.slice(0, visibles).map((v) => (
            <li key={v.id} className={`flex flex-col gap-1.5 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5 ${FILA_CLICABLE}`}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                  <Link href={`/admin/services/${v.servicioId}`} className={`font-mono text-[12px] text-[#C5A55A] hover:underline ${ENLACE_ESTIRADO}`}>
                    {codigoServicio(v.servicioId)}
                  </Link>
                  <StatusBadge tone={v.seLoQuitaron ? "amber" : (TONO[v.estado] ?? "blue")}>
                    {v.seLoQuitaron ? "Se lo quitaron" : (ESTADO_VIAJE[v.estado] ?? v.estado)}
                  </StatusBadge>
                  <span className="text-[12px] text-zinc-500">{v.tipo === "ida" ? "Ida" : "Regreso"}</span>
                </div>
                <span className="font-heading text-[15px] font-semibold tabular-nums text-white">
                  {v.pago !== null ? formatCurrency(v.pago) : v.tarifa !== null ? formatCurrency(v.tarifa) : "Sin tarifa"}
                </span>
              </div>
              <p className="text-[13px] text-zinc-300">
                {v.fecha ? `${fechaCorta(v.fecha)}, ${hora(v.fecha)}` : "Sin fecha"}
                {" · "}
                {v.modelos ?? "Sin modelo"}
                {" · "}
                <span className="capitalize">{v.zona}</span>
              </p>
              <p className="text-[12px] text-zinc-500">
                {v.minutosParaAceptar !== null ? `Aceptó en ${v.minutosParaAceptar} min` : "Sin hora de aceptación"}
                {v.minutosDeViaje !== null ? ` · ${v.minutosDeViaje} min de viaje` : ""}
                {v.externo ? ` · ${v.externo}` : ""}
                {v.motivoCorreccion ? ` · ${v.motivoCorreccion}` : ""}
              </p>
            </li>
          ))}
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
