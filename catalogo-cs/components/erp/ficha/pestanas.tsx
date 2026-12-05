"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface Pestana {
  id: string;
  label: string;
  /** Numero discreto junto a la etiqueta: cuantos servicios, cuantos eventos. */
  cuenta?: number;
  /** Punto rojo: hay algo en esta pestana que pide atencion. */
  alerta?: boolean;
  contenido: ReactNode;
}

/**
 * Pestanas de una ficha. Solo se ve una seccion a la vez: la ficha completa de
 * una persona son diez paneles, y uno debajo de otro se leen como ruido.
 *
 * La pestana elegida va en el `#` de la direccion, para poder compartir el
 * enlace a "Viajes" de un chofer o volver con el boton atras al mismo sitio.
 * Las demas se montan igual pero ocultas: cambiar de pestana no vuelve a pedir
 * nada y los filtros de cada una conservan lo que se escribio.
 */
export default function Pestanas({
  pestanas,
  etiqueta,
}: {
  pestanas: Pestana[];
  etiqueta: string;
}) {
  const [activa, setActiva] = useState(pestanas[0]?.id ?? "");
  const barra = useRef<HTMLDivElement>(null);
  /* Las pestanas llegan como un arreglo nuevo en cada render; los ids no cambian. */
  const ids = pestanas.map((pestana) => pestana.id).join(",");

  useEffect(() => {
    const validos = ids.split(",");
    const leer = () => {
      const id = window.location.hash.slice(1);
      if (validos.includes(id)) setActiva(id);
    };
    leer();
    window.addEventListener("hashchange", leer);
    return () => window.removeEventListener("hashchange", leer);
  }, [ids]);

  const elegir = (id: string) => {
    setActiva(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  /* Flechas izquierda y derecha, como pide el patron de pestanas accesibles. */
  const conTeclado = (evento: React.KeyboardEvent, indice: number) => {
    if (evento.key !== "ArrowRight" && evento.key !== "ArrowLeft") return;
    evento.preventDefault();
    const paso = evento.key === "ArrowRight" ? 1 : -1;
    const siguiente = pestanas[(indice + paso + pestanas.length) % pestanas.length];
    elegir(siguiente.id);
    barra.current
      ?.querySelector<HTMLButtonElement>(`[data-pestana="${siguiente.id}"]`)
      ?.focus();
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        ref={barra}
        role="tablist"
        aria-label={etiqueta}
        className="-mx-1 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-800 px-1"
      >
        {pestanas.map((pestana, indice) => {
          const seleccionada = pestana.id === activa;
          return (
            <button
              key={pestana.id}
              type="button"
              role="tab"
              id={`pestana-${pestana.id}`}
              data-pestana={pestana.id}
              aria-selected={seleccionada}
              aria-controls={`panel-${pestana.id}`}
              tabIndex={seleccionada ? 0 : -1}
              onClick={() => elegir(pestana.id)}
              onKeyDown={(evento) => conTeclado(evento, indice)}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[12px] font-semibold uppercase tracking-[0.08em] transition-colors",
                seleccionada
                  ? "text-[#E8D5A3] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-[#C5A55A]"
                  : "text-zinc-500 hover:text-zinc-300",
              )}
            >
              {pestana.label}
              {pestana.cuenta !== undefined ? (
                <span className="font-normal tabular-nums text-zinc-600">{pestana.cuenta}</span>
              ) : null}
              {pestana.alerta ? (
                <span aria-label="Requiere atención" className="h-1.5 w-1.5 rounded-full bg-red-500" />
              ) : null}
            </button>
          );
        })}
      </div>

      {pestanas.map((pestana) => (
        <div
          key={pestana.id}
          role="tabpanel"
          id={`panel-${pestana.id}`}
          aria-labelledby={`pestana-${pestana.id}`}
          hidden={pestana.id !== activa}
          className="flex flex-col gap-6"
        >
          {pestana.contenido}
        </div>
      ))}
    </div>
  );
}
