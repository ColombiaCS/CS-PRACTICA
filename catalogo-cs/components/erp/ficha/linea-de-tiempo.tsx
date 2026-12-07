"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { ENLACE_ESTIRADO, FILA_CLICABLE, Panel, codigoServicio } from "@/components/erp/primitives";
import { cn } from "@/lib/cn";
import { formatCurrency } from "@/lib/calculations";
import type { CategoriaDelEvento, EventoDelHistorial, TonoDelEvento } from "@/lib/types";

import { claveDelDia, diaLargo, hora } from "./formato";

const CATEGORIAS: Array<{ id: CategoriaDelEvento; label: string }> = [
  { id: "servicio", label: "Servicios" },
  { id: "viaje", label: "Viajes" },
  { id: "conducta", label: "Conducta" },
  { id: "calificacion", label: "Calificaciones" },
  { id: "dinero", label: "Dinero" },
  { id: "contenido", label: "Fotos" },
  { id: "reglamento", label: "Reglamento" },
  { id: "reto", label: "Retos" },
  { id: "jornada", label: "Jornada" },
  { id: "equipo", label: "Sobre otros" },
  { id: "chat", label: "Chats" },
  { id: "perfil", label: "Perfil" },
  { id: "acceso", label: "Accesos" },
];

const PUNTO: Record<TonoDelEvento, string> = {
  neutro: "bg-zinc-600",
  bueno: "bg-green-400",
  atencion: "bg-amber-400",
  grave: "bg-red-500",
};

/** Eventos que se pintan antes de pedir "Ver más". */
const PAGINA = 60;

/**
 * Todo lo que ha pasado con la persona, del mas reciente al mas antiguo,
 * agrupado por dia. Sirve igual para modelo, chofer, jefe y cliente: los
 * filtros salen solo de las categorias que traen eventos. Los accesos empiezan
 * apagados: son muchos y casi nunca son lo que se busca, pero estan a un clic.
 */
export default function LineaDeTiempo({
  eventos,
  recortados,
}: {
  eventos: EventoDelHistorial[];
  recortados: boolean;
}) {
  const [activas, setActivas] = useState<Set<CategoriaDelEvento>>(
    () => new Set(CATEGORIAS.map((c) => c.id).filter((id) => id !== "acceso")),
  );
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [visibles, setVisibles] = useState(PAGINA);

  const conteos = useMemo(() => {
    const c: Partial<Record<CategoriaDelEvento, number>> = {};
    for (const e of eventos) c[e.categoria] = (c[e.categoria] ?? 0) + 1;
    return c;
  }, [eventos]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return eventos.filter(
      (e) =>
        activas.has(e.categoria) &&
        (!soloAlertas || e.tono === "atencion" || e.tono === "grave") &&
        (!q ||
          e.titulo.toLowerCase().includes(q) ||
          (e.detalle ?? "").toLowerCase().includes(q) ||
          (e.servicioId ? codigoServicio(e.servicioId).toLowerCase().includes(q) : false)),
    );
  }, [eventos, activas, soloAlertas, busqueda]);

  const dias = useMemo(() => {
    const grupos: Array<{ clave: string; at: string; eventos: EventoDelHistorial[] }> = [];
    for (const e of filtrados.slice(0, visibles)) {
      const clave = claveDelDia(e.at);
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.clave === clave) ultimo.eventos.push(e);
      else grupos.push({ clave, at: e.at, eventos: [e] });
    }
    return grupos;
  }, [filtrados, visibles]);

  const alternar = (id: CategoriaDelEvento) => {
    setActivas((previas) => {
      const nuevas = new Set(previas);
      if (nuevas.has(id)) nuevas.delete(id);
      else nuevas.add(id);
      return nuevas;
    });
    setVisibles(PAGINA);
  };

  return (
    <Panel
      title="Todo lo que ha pasado"
      subtitle={`${eventos.length} movimientos${recortados ? ", los más recientes" : ""}`}
      flush
    >
      <div className="flex flex-col gap-3 border-b border-zinc-800 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipos de movimiento">
          {CATEGORIAS.filter((c) => conteos[c.id]).map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={activas.has(c.id)}
              onClick={() => alternar(c.id)}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                activas.has(c.id)
                  ? "border-[#C5A55A]/60 bg-[#C5A55A]/15 text-[#E8D5A3]"
                  : "border-zinc-800 text-zinc-500 hover:text-zinc-300",
              )}
            >
              {c.label} <span className="tabular-nums opacity-70">{conteos[c.id]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={busqueda}
            onChange={(evento) => {
              setBusqueda(evento.target.value);
              setVisibles(PAGINA);
            }}
            placeholder="Buscar: chofer, cliente, motivo, SR-..."
            aria-label="Buscar en el historial"
            className="min-w-0 flex-1 basis-56 rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#C5A55A]/50"
          />
          <label className="flex items-center gap-2 text-[12px] text-zinc-400">
            <input
              type="checkbox"
              checked={soloAlertas}
              onChange={(evento) => {
                setSoloAlertas(evento.target.checked);
                setVisibles(PAGINA);
              }}
              className="accent-[#C5A55A]"
            />
            Solo lo que requiere atención
          </label>
        </div>
      </div>

      {dias.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">
          Ningún movimiento coincide con el filtro.
        </p>
      ) : (
        <div className="flex flex-col">
          {dias.map((dia) => (
            <section key={dia.clave} className="border-b border-zinc-800/60 last:border-b-0">
              <h3 className="bg-zinc-950/80 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8B7635] sm:px-5">
                {diaLargo(dia.at)}
              </h3>
              <ol className="flex flex-col">
                {dia.eventos.map((e, indice) => (
                  <li
                    key={`${e.at}-${e.titulo}-${indice}`}
                    className={cn("flex gap-3 px-4 py-2.5 sm:px-5", e.servicioId && FILA_CLICABLE)}
                  >
                    <span className="w-[4.25rem] shrink-0 whitespace-nowrap pt-0.5 text-[11px] tabular-nums text-zinc-500">
                      {hora(e.at)}
                    </span>
                    <span
                      aria-hidden
                      className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", PUNTO[e.tono])}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span
                          className={cn(
                            "text-[13px] font-semibold text-zinc-100",
                            e.tono === "grave" && "text-red-300",
                          )}
                        >
                          {e.titulo}
                        </span>
                        {e.monto !== null && e.monto !== 0 ? (
                          <span className="text-[12px] tabular-nums text-zinc-300">
                            {formatCurrency(e.monto)}
                          </span>
                        ) : null}
                      </div>
                      {e.detalle ? (
                        <p className="break-words text-[12px] text-zinc-500">{e.detalle}</p>
                      ) : null}
                      {e.servicioId ? (
                        <Link
                          href={`/admin/services/${e.servicioId}`}
                          className={`w-fit font-mono text-[11px] text-[#C5A55A]/80 hover:text-[#C5A55A] hover:underline ${ENLACE_ESTIRADO}`}
                        >
                          {codigoServicio(e.servicioId)}
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {filtrados.length > visibles ? (
        <button
          type="button"
          onClick={() => setVisibles((n) => n + PAGINA)}
          className="border-t border-zinc-800 px-5 py-3 text-[12px] font-semibold text-[#C5A55A] hover:bg-[#C5A55A]/5"
        >
          Ver {Math.min(PAGINA, filtrados.length - visibles)} más de {filtrados.length - visibles}
        </button>
      ) : null}
    </Panel>
  );
}
