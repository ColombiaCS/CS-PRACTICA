"use client";

import { useState } from "react";

import type { ResumenDeReferidos } from "@/lib/referidos";
import TarjetaDePerfil from "./TarjetaDePerfil";

/**
 * Invitar a tres amigos: el cliente comparte su codigo o su enlace y, cuando
 * los tres terminan su primer servicio, gana un servicio gratis.
 *
 * Muestra el cupo del ciclo en curso: con tres referidos no admite otro hasta
 * que los tres cumplan, y decirlo evita que alguien se quede sin entender por
 * que su codigo ya no funciona.
 */
export default function TarjetaDeReferidos({
  resumen,
}: {
  resumen: ResumenDeReferidos;
}) {
  const [copiado, setCopiado] = useState<"codigo" | "enlace" | null>(null);
  const cuadrados = resumen.referidos.filter(
    (r) => r.estado === "servicio_cuadrado",
  ).length;
  const lleno = resumen.cupo.disponibles === 0;

  async function copiar(texto: string, que: "codigo" | "enlace") {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      window.setTimeout(() => setCopiado(null), 2000);
    } catch {
      // Sin permiso para el portapapeles el cliente puede copiar a mano.
    }
  }

  return (
    <TarjetaDePerfil id="perfil-referidos" titulo="Invita a tus amigos">
      <p className="text-sm leading-relaxed text-zinc-400">
        Cuando tres amigos a los que invitaste terminen su primer servicio, ganas un servicio gratis.
        {resumen.premiosGanados > 0
          ? ` Ya ganaste ${resumen.premiosGanados} ${resumen.premiosGanados === 1 ? "servicio gratis" : "servicios gratis"}.`
          : ""}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="rounded-lg border border-[#C5A55A]/40 bg-black/40 px-4 py-2.5 font-mono text-lg tracking-[0.2em] text-[#E8D5A3]">
          {resumen.codigo}
        </span>
        <button
          type="button"
          onClick={() => void copiar(resumen.codigo, "codigo")}
          className="min-h-11 rounded-lg border border-[#C5A55A]/60 px-4 text-xs font-bold uppercase tracking-[0.15em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A]"
        >
          {copiado === "codigo" ? "Código copiado" : "Copiar código"}
        </button>
        <button
          type="button"
          onClick={() =>
            void copiar(
              `${window.location.origin}/registro?ref=${resumen.codigo}`,
              "enlace",
            )
          }
          className="min-h-11 rounded-lg border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.15em] text-zinc-300 transition-colors hover:border-[#C5A55A]/60 hover:text-[#E8D5A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A]"
        >
          {copiado === "enlace" ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs text-zinc-500">Invitados en este ciclo</dt>
          <dd className="mt-1 text-sm font-medium text-white">
            {resumen.cupo.usados} de {resumen.cupo.maximo}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Ya hicieron su servicio</dt>
          <dd className="mt-1 text-sm font-medium text-white">{cuadrados}</dd>
        </div>
      </dl>

      {lleno ? (
        <p className="mt-4 text-xs leading-relaxed text-zinc-500">
          Ya tienes tres invitados. Podrás invitar a otros cuando los tres terminen su primer
          servicio.
        </p>
      ) : null}
    </TarjetaDePerfil>
  );
}
