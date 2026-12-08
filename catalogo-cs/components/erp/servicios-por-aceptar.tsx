"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import AvisoDeCercania from "@/components/erp/aviso-de-cercania";
import { METODO_PAGO } from "@/components/erp/ficha/formato";
import {
  CONTROL_INTERNO,
  ENLACE_ESTIRADO,
  TARJETA_CLICABLE,
  codigoServicio,
} from "@/components/erp/primitives";
import { useJefeRealtime } from "@/hooks/useJefeRealtime";
import { formatCurrency } from "@/lib/calculations";
import { cn } from "@/lib/cn";
import { advertenciaPorAprobar } from "@/lib/cobro-por-cercania";
import { decideServiceAction } from "@/lib/data/services";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";
import {
  eventoAfectaPorAceptar,
  minutosEsperando,
  ordenarPorAntiguedad,
  textoDeEspera,
  urgenciaDeEspera,
  type ServicioPorAceptar,
  type UrgenciaDeEspera,
} from "@/lib/por-aceptar";

/**
 * Servicios por aceptar, lo primero del Centro de Mando.
 *
 * Antes un servicio pendiente no aparecia en la bandeja del admin: habia que ir
 * a la lista de servicios y buscarlo entre todos los demas. Aqui cada uno es
 * una tarjeta grande, como la oferta que ve un chofer o la solicitud de una
 * modelo, con lo necesario para decidir y los botones ahi mismo. El que mas
 * lleva esperando va primero y su borde sube de tono con los minutos.
 *
 * Vive fuera del tablero personalizable a proposito: no se oculta ni se
 * reordena, porque un cliente esperando no es un widget de preferencia.
 * Si no hay nada, no ocupa espacio.
 */

const FORMATO_FECHA = new Intl.DateTimeFormat(APP_LOCALE, {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: APP_TIME_ZONE,
});

const FORMATO_HORA = new Intl.DateTimeFormat(APP_LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: APP_TIME_ZONE,
});

/** El color solo codifica la urgencia; el resto de la tarjeta es neutro. */
const TONO: Record<
  UrgenciaDeEspera,
  { borde: string; espera: string; etiqueta: string }
> = {
  normal: {
    borde: "border-[#C5A55A]/40",
    espera: "border-[#C5A55A]/40 bg-[#C5A55A]/10 text-[#E8D5A3]",
    etiqueta: "",
  },
  atencion: {
    borde: "border-amber-400/60",
    espera: "border-amber-400/50 bg-amber-400/10 text-amber-200",
    etiqueta: "Lleva un rato",
  },
  urgente: {
    borde: "border-red-400/70",
    espera: "border-red-400/60 bg-red-400/10 text-red-300",
    etiqueta: "Urgente",
  },
};

function fechaDelServicio(servicio: ServicioPorAceptar): string {
  if (servicio.tipoAgenda === "programado" && servicio.fechaProgramada) {
    const fecha = new Date(servicio.fechaProgramada);
    if (!Number.isNaN(fecha.getTime())) {
      return `Programado para ${FORMATO_FECHA.format(fecha)}`;
    }
  }
  const pedido = new Date(servicio.createdAt);
  return Number.isNaN(pedido.getTime())
    ? "Inmediato"
    : `Inmediato, pedido a las ${FORMATO_HORA.format(pedido)}`;
}

function horasDelServicio(servicio: ServicioPorAceptar): string {
  if (servicio.duracionIndefinida) return "Tiempo abierto";
  const horas = Number(servicio.duracionPactadaHoras);
  if (!Number.isFinite(horas)) return "Sin definir";
  return `${horas} ${horas === 1 ? "hora" : "horas"}`;
}

function Dato({ etiqueta, children }: { etiqueta: string; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
        {etiqueta}
      </dt>
      <dd className="mt-0.5 break-words text-sm text-zinc-200">{children}</dd>
    </div>
  );
}

function Tarjeta({
  servicio,
  ahora,
  onResuelto,
}: {
  servicio: ServicioPorAceptar;
  ahora: number;
  onResuelto: (id: string) => void;
}) {
  const router = useRouter();
  const aprobacionId = useId();
  const [pendiente, setPendiente] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [apruebaUbicacion, setApruebaUbicacion] = useState(false);

  const grupal = servicio.serviceType === "grupal";
  const porAprobar = advertenciaPorAprobar(servicio);
  const minutos = minutosEsperando(servicio.createdAt, ahora);
  const urgencia = urgenciaDeEspera(minutos);
  const tono = TONO[urgencia];
  const cliente =
    servicio.cliente?.nombre?.trim() ||
    servicio.clienteNombreLibre?.trim() ||
    "Cliente sin nombre";
  const modelo = servicio.empleada?.nombreArtistico || "Modelo sin asignar";
  const ubicacion =
    servicio.locationNameSnapshot?.trim() ||
    servicio.locationAddressSnapshot?.trim() ||
    "Sin ubicación indicada";
  const expediente = `/admin/services/${servicio.id}`;

  async function decidir(decision: "aceptar" | "rechazar") {
    setPendiente(true);
    try {
      const resultado = await decideServiceAction(
        servicio.id,
        decision,
        "chofer",
        undefined,
        decision === "aceptar" && apruebaUbicacion,
      );
      if (!resultado.success) {
        toast.error(resultado.error ?? "No se pudo procesar el servicio");
        return;
      }
      toast.success(
        decision === "aceptar"
          ? "Servicio aceptado. Se avisó a la modelo."
          : "Servicio rechazado",
      );
      onResuelto(servicio.id);
      router.refresh();
    } finally {
      setPendiente(false);
    }
  }

  return (
    <li
      className={cn(
        "flex flex-col gap-4 rounded-2xl border bg-black/60 p-4 sm:p-5",
        TARJETA_CLICABLE,
        tono.borde,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#C5A55A]">
            {grupal ? "Servicio grupal" : "Servicio por aceptar"}{" "}
            <span className="text-zinc-500">{codigoServicio(servicio.id)}</span>
          </p>
          <h3 className="mt-1 font-heading text-xl leading-tight text-white sm:text-2xl">
            <Link
              href={expediente}
              className={cn(ENLACE_ESTIRADO, "rounded-sm")}
            >
              {cliente}
            </Link>
          </h3>
          <p className="mt-0.5 text-sm text-zinc-400">con {modelo}</p>
        </div>
        <p
          className={cn(
            "shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider",
            tono.espera,
          )}
        >
          Espera {textoDeEspera(minutos)}
          {tono.etiqueta ? ` · ${tono.etiqueta}` : ""}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">
        <div className="col-span-2 min-w-0 lg:col-span-2">
          <Dato etiqueta="Ubicación">
            {servicio.habitacion
              ? `${ubicacion}, habitación ${servicio.habitacion}`
              : ubicacion}
          </Dato>
        </div>
        <Dato etiqueta="Duración">{horasDelServicio(servicio)}</Dato>
        <Dato etiqueta="Total">{formatCurrency(servicio.totalFinal)}</Dato>
        <div className="col-span-2 min-w-0 lg:col-span-2">
          <Dato etiqueta="Fecha y hora">{fechaDelServicio(servicio)}</Dato>
        </div>
        <Dato etiqueta="Método de pago">
          {METODO_PAGO[servicio.metodoPago] ?? servicio.metodoPago}
        </Dato>
      </dl>

      <AvisoDeCercania servicio={servicio} />

      <div className={cn(CONTROL_INTERNO, "flex flex-col gap-3")}>
        {grupal ? (
          <p className="text-xs leading-relaxed text-zinc-400">
            Los servicios grupales se inician desde su organizador. Abre el
            expediente para revisarlo.
          </p>
        ) : (
          <>
            {porAprobar ? (
              <label
                htmlFor={aprobacionId}
                className="flex items-start gap-3 text-sm text-zinc-300"
              >
                <input
                  id={aprobacionId}
                  type="checkbox"
                  checked={apruebaUbicacion}
                  onChange={(evento) =>
                    setApruebaUbicacion(evento.target.checked)
                  }
                  className="mt-1 h-4 w-4 accent-[#C5A55A]"
                />
                <span>
                  Apruebo esta ubicación. Se cobra la tarifa externa normal, no
                  el cargo del lugar vetado.
                </span>
              </label>
            ) : null}

            {rechazando ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <p className="text-sm text-zinc-300 sm:col-span-2">
                  ¿Rechazar este servicio? Se avisa a la modelo y al cliente.
                </p>
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() => setRechazando(false)}
                  className="min-h-12 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-wider text-zinc-300 transition-colors hover:text-white disabled:opacity-50"
                >
                  Volver
                </button>
                <button
                  type="button"
                  disabled={pendiente}
                  aria-busy={pendiente}
                  onClick={() => decidir("rechazar")}
                  className="min-h-12 rounded-xl border border-red-400/60 px-4 text-xs font-bold uppercase tracking-wider text-red-200 transition-colors hover:bg-red-500 hover:text-black disabled:opacity-50"
                >
                  {pendiente ? "Rechazando..." : "Sí, rechazar"}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={pendiente || (porAprobar && !apruebaUbicacion)}
                  aria-busy={pendiente}
                  onClick={() => decidir("aceptar")}
                  className="min-h-12 rounded-xl bg-[#C5A55A] px-4 text-xs font-bold uppercase tracking-wider text-black transition-colors hover:bg-[#d8b769] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
                >
                  {pendiente ? "Aceptando..." : "Aceptar"}
                </button>
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() => setRechazando(true)}
                  className="min-h-12 rounded-xl border border-red-400/50 px-4 text-xs font-bold uppercase tracking-wider text-red-200 transition-colors hover:bg-red-500 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A55A] disabled:opacity-50"
                >
                  Rechazar
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export default function ServiciosPorAceptar({
  servicios,
  solicitudesManuales = 0,
  ahoraInicial,
}: {
  servicios: ServicioPorAceptar[];
  /** Solicitudes de servicio manual pendientes: viven en otra tabla y pantalla. */
  solicitudesManuales?: number;
  /** Hora del servidor al renderizar, para que la espera no cambie al hidratar. */
  ahoraInicial: number;
}) {
  const router = useRouter();
  const [ahora, setAhora] = useState(ahoraInicial);
  const [resueltos, setResueltos] = useState<ReadonlySet<string>>(new Set());
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  // La espera avanza sola: sin esto un servicio parado diez minutos se vería
  // igual de tranquilo que uno recién llegado hasta la siguiente recarga.
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(reloj);
  }, []);

  const refrescar = useCallback(() => {
    // Varios eventos seguidos (un servicio nuevo suele traer dos o tres) piden
    // la pantalla una sola vez.
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => router.refresh(), 600);
  }, [router]);

  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    [],
  );

  useJefeRealtime({
    onEvent: (evento) => {
      if (eventoAfectaPorAceptar(evento.type)) refrescar();
    },
  });

  // Quien vuelve a la pestaña espera ver lo de ahora, no lo de hace una hora.
  useEffect(() => {
    function alVolver() {
      if (document.visibilityState !== "visible") return;
      setAhora(Date.now());
      router.refresh();
    }
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [router]);

  const visibles = ordenarPorAntiguedad(servicios).filter(
    (servicio) => !resueltos.has(servicio.id),
  );

  // El contador en el titulo de la pestaña: se ve aunque el panel este en
  // segundo plano, que es cuando mas falta hace.
  useEffect(() => {
    const original = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = visibles.length > 0 ? `(${visibles.length}) ${original}` : original;
    return () => {
      document.title = original;
    };
  }, [visibles.length]);

  const manuales = solicitudesManuales > 0;
  if (visibles.length === 0 && !manuales) return null;

  return (
    <section
      aria-label="Servicios por aceptar"
      className="flex flex-col gap-3"
    >
      {visibles.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              className="font-heading text-lg font-semibold tracking-[0.04em] text-[#E8D5A3]"
            >
              Servicios por aceptar
            </h2>
            <span
              role="status"
              className="rounded-full border border-[#C5A55A]/40 bg-[#C5A55A]/10 px-3 py-1 text-[11px] font-bold text-[#E8D5A3]"
            >
              {visibles.length === 1
                ? "1 esperando"
                : `${visibles.length} esperando`}
            </span>
          </div>
          <ul className="flex flex-col gap-3">
            {visibles.map((servicio) => (
              <Tarjeta
                key={servicio.id}
                servicio={servicio}
                ahora={ahora}
                onResuelto={(id) =>
                  setResueltos((actuales) => new Set(actuales).add(id))
                }
              />
            ))}
          </ul>
        </>
      ) : null}

      {manuales ? (
        <Link
          href="/admin/servicios-manuales"
          className="rounded-xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 transition-colors hover:border-[#C5A55A]/40 hover:text-white"
        >
          {solicitudesManuales === 1
            ? "1 solicitud de servicio manual espera aprobación"
            : `${solicitudesManuales} solicitudes de servicio manual esperan aprobación`}
        </Link>
      ) : null}
    </section>
  );
}
