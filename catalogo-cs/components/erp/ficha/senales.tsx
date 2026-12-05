"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";

export type Senal = { texto: string; tono: "bueno" | "atencion" | "grave" };

const ORDEN: Record<Senal["tono"], number> = { grave: 0, atencion: 1, bueno: 2 };

const TONO: Record<Senal["tono"], string> = {
  grave: "border-red-400/30 bg-red-400/[0.07] text-red-300",
  atencion: "border-amber-400/30 bg-amber-400/[0.07] text-amber-200",
  bueno: "border-green-400/25 bg-green-400/[0.06] text-green-300",
};

/** Cuantas se ven sin pedirlo. */
const VISIBLES = 4;

/**
 * Las senales de una ficha en frases cortas, lo grave primero. Se muestran
 * cuatro y el resto queda a un clic: doce chips de colores juntos se leen como
 * alarma aunque la mitad sean buenas noticias.
 */
export default function Senales({ senales }: { senales: Senal[] }) {
  const [todas, setTodas] = useState(false);
  if (senales.length === 0) {
    return (
      <p className="text-[13px] text-zinc-500">
        Sin señales de alerta ni logros destacados todavía.
      </p>
    );
  }
  const ordenadas = [...senales].sort((a, b) => ORDEN[a.tono] - ORDEN[b.tono]);
  const lista = todas ? ordenadas : ordenadas.slice(0, VISIBLES);

  return (
    <ul className="flex flex-wrap items-center gap-2">
      {lista.map((senal) => (
        <li
          key={senal.texto}
          className={cn("rounded-lg border px-3 py-1.5 text-[12px] font-medium", TONO[senal.tono])}
        >
          {senal.texto}
        </li>
      ))}
      {ordenadas.length > VISIBLES ? (
        <li>
          <button
            type="button"
            onClick={() => setTodas((valor) => !valor)}
            className="px-2 py-1.5 text-[12px] font-semibold text-[#C5A55A] hover:text-[#E8D5A3]"
          >
            {todas ? "Ver menos" : `Ver ${ordenadas.length - VISIBLES} más`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
