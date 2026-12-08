"use client";

import { useId, useState } from "react";
import { OctagonX, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";
import { cn } from "@/lib/cn";

/**
 * Detener la busqueda de chofer de un viaje, y las salidas despues de hacerlo.
 *
 * Hasta ahora el jefe solo podia "volver a buscar" cuando el reparto se agotaba
 * o cambiar a Uber: mientras se ofrecia o reintentaba no habia forma de pararlo.
 * Detener NO cancela el viaje ni el servicio: lo deja sin chofer y fuera del
 * reparto hasta que alguien lo reanude, lo pase a Uber o se lo asigne a mano.
 *
 * El componente es el mismo en el panel del jefe y en el expediente del admin;
 * cada uno le pasa sus propias acciones de servidor, que devuelven el mismo
 * resultado `{ success, error }`.
 */

type Resultado = { success: boolean; error?: string };

export type BusquedaDelViaje = {
  repartoDetenidoAt?: string | null;
  repartoDetenidoPorNombre?: string | null;
  repartoDetenidoMotivo?: string | null;
};

const HORA = new Intl.DateTimeFormat(APP_LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: APP_TIME_ZONE,
});

/** "Busqueda detenida por Ana a las 14:05", sin inventar lo que no se guardo. */
export function textoDeBusquedaDetenida(viaje: BusquedaDelViaje): string {
  const quien = viaje.repartoDetenidoPorNombre?.trim();
  const fecha = viaje.repartoDetenidoAt
    ? new Date(viaje.repartoDetenidoAt)
    : null;
  const hora =
    fecha && !Number.isNaN(fecha.getTime()) ? HORA.format(fecha) : null;
  return `Búsqueda detenida${quien ? ` por ${quien}` : ""}${hora ? ` a las ${hora}` : ""}`;
}

export default function DetenerBusquedaChofer({
  viaje,
  onDetener,
  onReanudar,
  onUber,
  className,
}: {
  viaje: BusquedaDelViaje;
  onDetener: (motivo?: string) => Promise<Resultado>;
  onReanudar: () => Promise<Resultado>;
  /** Pasa el viaje a Uber / DiDi; si falta, la salida no se ofrece. */
  onUber?: () => void | Promise<unknown>;
  className?: string;
}) {
  const motivoId = useId();
  const [confirmando, setConfirmando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [pendiente, setPendiente] = useState(false);
  const detenida = Boolean(viaje.repartoDetenidoAt);

  async function ejecutar(
    accion: () => Promise<Resultado>,
    exito: string,
  ): Promise<void> {
    setPendiente(true);
    try {
      const resultado = await accion();
      if (!resultado.success) {
        toast.error(resultado.error ?? "No se pudo completar la acción");
        return;
      }
      toast.success(exito);
      setConfirmando(false);
      setMotivo("");
    } finally {
      setPendiente(false);
    }
  }

  if (detenida) {
    return (
      <div
        role="status"
        className={cn(
          "rounded-xl border border-amber-400/40 bg-amber-400/5 p-4",
          className,
        )}
      >
        <p className="text-sm font-semibold text-amber-200">
          {textoDeBusquedaDetenida(viaje)}
        </p>
        {viaje.repartoDetenidoMotivo ? (
          <p className="mt-1 text-xs text-zinc-400">
            Motivo: {viaje.repartoDetenidoMotivo}
          </p>
        ) : null}
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          El viaje sigue activo pero ningún chofer lo recibe. Vuelve a buscar o
          resuélvelo con Uber / DiDi.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={pendiente}
            aria-busy={pendiente}
            onClick={() =>
              ejecutar(onReanudar, "Buscando chofer de nuevo")
            }
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#C5A55A] px-4 text-xs font-bold uppercase tracking-wider text-black transition-colors hover:bg-[#d8b769] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
          >
            <RotateCcw size={14} aria-hidden="true" />
            {pendiente ? "Buscando..." : "Volver a buscar"}
          </button>
          {onUber ? (
            <button
              type="button"
              disabled={pendiente}
              onClick={() => void onUber()}
              className="min-h-11 rounded-xl border border-[#C5A55A] px-4 text-xs font-bold uppercase tracking-wider text-[#E8D5A3] transition-colors hover:bg-[#C5A55A]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A55A] disabled:opacity-50"
            >
              Cambiar a Uber
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className={cn(
          "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 text-xs font-semibold uppercase tracking-wider text-zinc-300 transition-colors hover:border-red-400/60 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A55A]",
          className,
        )}
      >
        <OctagonX size={14} aria-hidden="true" />
        Detener búsqueda
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Confirmar que se detiene la búsqueda de chofer"
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-zinc-700 bg-black/60 p-3",
        className,
      )}
    >
      <p className="text-xs leading-relaxed text-zinc-300">
        Se retira la oferta al chofer y no se vuelve a buscar. El viaje y el
        servicio no se cancelan.
      </p>
      <label htmlFor={motivoId} className="text-[11px] text-zinc-500">
        Motivo, opcional
      </label>
      <input
        id={motivoId}
        value={motivo}
        onChange={(evento) => setMotivo(evento.target.value)}
        maxLength={200}
        className="rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-200 outline-none focus:border-[#C5A55A]/50"
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={pendiente}
          onClick={() => {
            setConfirmando(false);
            setMotivo("");
          }}
          className="min-h-11 rounded-xl border border-zinc-800 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 transition-colors hover:text-white disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={pendiente}
          aria-busy={pendiente}
          onClick={() =>
            ejecutar(
              () => onDetener(motivo.trim() || undefined),
              "Búsqueda detenida",
            )
          }
          className="min-h-11 rounded-xl border border-red-400/50 px-3 text-[11px] font-bold uppercase tracking-wider text-red-200 transition-colors hover:bg-red-500 hover:text-black disabled:opacity-50"
        >
          {pendiente ? "Deteniendo..." : "Detener"}
        </button>
      </div>
    </div>
  );
}
