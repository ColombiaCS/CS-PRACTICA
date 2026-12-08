"use client";

import { useState } from "react";

import type { EstadoDeAcceso } from "@/lib/acceso-cliente";
import type { AccionDeAcceso } from "@/lib/actions/acceso-clientes";
import type { ClientDossier } from "@/lib/types";
import { APP_LOCALE } from "@/lib/locale";
import {
  ACCIONES_POR_ESTADO,
  ETIQUETA_DE_ACCION,
  ETIQUETA_DE_ESTADO,
  ETIQUETA_DE_ORIGEN,
  FormularioDeCambio,
  InsigniaDeAcceso,
} from "./cambio-de-acceso";

const fechaHora = (valor: string | null) =>
  valor
    ? new Date(valor).toLocaleString(APP_LOCALE, {
        timeZone: "America/Mexico_City",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Sin fecha";

/**
 * Acceso exclusivo en la ficha del cliente. El jefe ve el estado y los ultimos
 * cambios; los botones solo se pintan para el admin (el backend lo exige de
 * todos modos).
 */
export default function TarjetaDeAccesoAdmin({
  clienteId,
  acceso,
  puedeCambiar,
}: {
  clienteId: string;
  acceso: ClientDossier["acceso"];
  puedeCambiar: boolean;
}) {
  const [estado, setEstado] = useState<EstadoDeAcceso>(acceso.estado);
  const [accion, setAccion] = useState<AccionDeAcceso | null>(null);

  if (!acceso.tieneCuenta) {
    return (
      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
          Acceso exclusivo
        </h2>
        <p className="mt-4 text-sm text-zinc-500">
          Este cliente no tiene cuenta web, así que el acceso no aplica.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        Acceso exclusivo
      </h2>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <InsigniaDeAcceso estado={estado} />
        <span className="text-xs text-zinc-500">
          {ETIQUETA_DE_ORIGEN[acceso.origen] ?? acceso.origen}
        </span>
      </div>

      {puedeCambiar && !accion ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {ACCIONES_POR_ESTADO[estado].map((posible) => (
            <button
              key={posible}
              type="button"
              onClick={() => setAccion(posible)}
              className="min-h-11 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
            >
              {ETIQUETA_DE_ACCION[posible]}
            </button>
          ))}
        </div>
      ) : null}
      {puedeCambiar && accion ? (
        <FormularioDeCambio
          clienteId={clienteId}
          accion={accion}
          onCancelar={() => setAccion(null)}
          onListo={(nuevo) => {
            setEstado(nuevo);
            setAccion(null);
          }}
        />
      ) : null}

      <h3 className="mt-6 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        Últimos cambios
      </h3>
      {acceso.eventos.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">Sin cambios registrados.</p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {acceso.eventos.map((evento, indice) => (
            <li
              key={`${evento.createdAt}-${indice}`}
              className="border-b border-zinc-800/50 py-2.5 last:border-b-0"
            >
              <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                {fechaHora(evento.createdAt)} ·{" "}
                {ETIQUETA_DE_ESTADO[evento.estadoNuevo]}
                {evento.actor ? ` · ${evento.actor}` : " · Sistema"}
              </p>
              <p className="mt-1 text-sm text-zinc-300">{evento.motivo}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
