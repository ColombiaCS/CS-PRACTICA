"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck } from "lucide-react";
import { toast } from "sonner";

import {
  getEmpleadasPorCalificar,
  getEncuestasRespondidas,
  responderEncuestaDeViaje,
  type EmpleadaPorCalificar,
  type RespuestaDeEncuesta,
} from "@/lib/actions/driver-portal";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";

/**
 * Encuesta de fin de viaje.
 *
 * Al terminar cada viaje el chofer dice como iba vestida la empleada y como lo
 * trato. Queda como evidencia del comportamiento de las modelos y cuenta para
 * los retos del chofer. La tarjeta desaparece sola cuando no queda ninguna
 * encuesta pendiente, que es lo normal: solo aparece cuando hay algo que hacer.
 *
 * Cuando algo salio mal hace falta contar que paso: una mala respuesta sin
 * explicacion no sirve como evidencia.
 */

type Respuestas = {
  vestimenta: RespuestaDeEncuesta;
  trato: RespuestaDeEncuesta;
};

const INICIALES: Respuestas = { vestimenta: "bien", trato: "bien" };

export default function CalificarEmpleada() {
  const router = useRouter();
  const [pendientes, setPendientes] = useState<EmpleadaPorCalificar[] | null>(null);
  const [respondidas, setRespondidas] = useState(0);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [respuestas, setRespuestas] = useState<Respuestas>(INICIALES);
  const [comentario, setComentario] = useState("");
  const [enviando, startTransition] = useTransition();

  const releer = useCallback(async () => {
    try {
      const [lista, total] = await Promise.all([
        getEmpleadasPorCalificar(),
        getEncuestasRespondidas(),
      ]);
      setPendientes(lista);
      setRespondidas(total);
    } catch {
      // Sin lista no se dibuja nada; el resto del portal sigue funcionando.
      setPendientes([]);
    }
  }, []);

  useEffect(() => {
    void releer();
  }, [releer]);

  if (!pendientes || pendientes.length === 0) return null;

  const hayMala = respuestas.vestimenta === "mal" || respuestas.trato === "mal";

  function abrir(viajeId: string) {
    setAbierto(viajeId);
    setRespuestas(INICIALES);
    setComentario("");
  }

  function enviar(viajeId: string) {
    if (hayMala && comentario.trim().length < 3) {
      toast.error("Cuenta qué pasó cuando algo salió mal.");
      return;
    }
    startTransition(async () => {
      const resultado = await responderEncuestaDeViaje({
        viajeId,
        ...respuestas,
        comentario,
      });
      if (!resultado.success) {
        toast.error(resultado.error ?? "No se pudo enviar la encuesta.");
        return;
      }
      toast.success("Encuesta enviada");
      setAbierto(null);
      await releer();
      router.refresh();
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[#C5A55A]/40 bg-white/[0.02] p-4">
      <h3 className="flex items-center gap-2 text-sm font-bold text-white">
        <ClipboardCheck size={15} className="text-[#E8D5A3]" />
        Encuesta de tus viajes
      </h3>
      <p className="text-[11px] leading-relaxed text-gray-400">
        Al terminar cada viaje cuéntanos cómo iba vestida la pasajera y cómo te trató. Llevas{" "}
        {respondidas} {respondidas === 1 ? "encuesta contestada" : "encuestas contestadas"}.
      </p>

      <div className="space-y-2">
        {pendientes.map((pendiente) => (
          <div
            key={pendiente.viajeId}
            className="rounded-xl border border-white/5 bg-black/40 p-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {pendiente.empleadaNombre || "Empleada"}
                </p>
                <p className="text-[10px] capitalize text-gray-500">
                  {`Viaje de ${pendiente.tipo}`}
                  {formatFecha(pendiente.fecha) ? ` · ${formatFecha(pendiente.fecha)}` : ""}
                </p>
              </div>
              {abierto !== pendiente.viajeId && (
                <button
                  type="button"
                  onClick={() => abrir(pendiente.viajeId)}
                  className="shrink-0 rounded-lg border border-[#C5A55A] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#E8D5A3] transition-colors hover:bg-[#C5A55A] hover:text-black"
                >
                  Contestar
                </button>
              )}
            </div>

            {abierto === pendiente.viajeId && (
              <div className="mt-3 space-y-4 border-t border-white/5 pt-3">
                <Pregunta
                  titulo="¿Cómo iba vestida?"
                  valor={respuestas.vestimenta}
                  onChange={(vestimenta) => setRespuestas((r) => ({ ...r, vestimenta }))}
                />
                <Pregunta
                  titulo="¿Cómo te trató?"
                  valor={respuestas.trato}
                  onChange={(trato) => setRespuestas((r) => ({ ...r, trato }))}
                />

                <textarea
                  aria-label="Comentario sobre el viaje"
                  value={comentario}
                  onChange={(evento) => setComentario(evento.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder={
                    hayMala
                      ? "Cuenta qué pasó (obligatorio)"
                      : "Algo que quieras añadir (opcional)"
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-xs text-white outline-none placeholder:text-gray-600 focus:border-[#C5A55A]"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAbierto(null)}
                    disabled={enviando}
                    className="flex-1 rounded-lg border border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400 transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
                  >
                    Ahora no
                  </button>
                  <button
                    type="button"
                    onClick={() => enviar(pendiente.viajeId)}
                    disabled={enviando}
                    aria-busy={enviando}
                    className="flex-1 rounded-lg border border-[#C5A55A] bg-[#C5A55A] px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-black transition-colors hover:bg-[#E8D5A3] disabled:opacity-40"
                  >
                    {enviando ? "Enviando" : "Enviar"}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Pregunta({
  titulo,
  valor,
  onChange,
}: {
  titulo: string;
  valor: RespuestaDeEncuesta;
  onChange: (valor: RespuestaDeEncuesta) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
        {titulo}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {(["bien", "mal"] as const).map((opcion) => {
          const activa = valor === opcion;
          return (
            <button
              key={opcion}
              type="button"
              aria-pressed={activa}
              onClick={() => onChange(opcion)}
              className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
                activa
                  ? opcion === "bien"
                    ? "border-[#C5A55A] bg-[#C5A55A] text-black"
                    : "border-red-400 bg-red-400/15 text-red-300"
                  : "border-white/10 text-gray-400 hover:border-white/25 hover:text-white"
              }`}
            >
              {opcion === "bien" ? "Bien" : "Mal"}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function formatFecha(iso?: string | null) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat(APP_LOCALE, {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return null;
  }
}
