"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, MapPin, MapPinOff, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { generarCodigoTelegramAction } from "@/lib/actions/telegram-ubicacion";
import type { CodigoTelegram, UbicacionTelegram } from "@/lib/types";

/**
 * Compartir la ubicacion por Telegram, que es la via que sigue funcionando con
 * el telefono bloqueado o el portal cerrado.
 *
 * Es la accion que mas falta hace en el dia, asi que va arriba y en grande. La
 * ubicacion del navegador (`CompartirUbicacion`) queda debajo como alternativa:
 * Telegram no es obligatorio y el reparto funciona con cualquiera de las dos.
 *
 * El estado lo calcula el backend; aqui solo se dibuja. Cuando la modelo vuelve
 * de Telegram, `ActualizarEnVivo` refresca la pantalla y el estado cambia solo.
 */

/** Cuatro estados, cuatro bloques: cada uno dice una sola cosa y pide una sola accion. */
export default function UbicacionPorTelegram({
  estado,
}: {
  estado: UbicacionTelegram | null;
}) {
  // Sin bot configurado (o sin poder leer el estado) no hay nada que ofrecer.
  if (!estado || !estado.disponible) return null;

  const abrirBot = estado.botUsername
    ? `https://t.me/${estado.botUsername}`
    : null;

  switch (estado.estado) {
    case "sin_vincular":
      return <Conectar />;
    case "bloqueado":
      return <Bloqueado enlace={abrirBot} />;
    case "compartiendo":
      return <Compartiendo estado={estado} enlace={abrirBot} />;
    case "sin_compartir":
      return <SinCompartir estado={estado} enlace={abrirBot} />;
  }
}

function Conectar() {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [codigo, setCodigo] = useState<CodigoTelegram | null>(null);

  function conectar() {
    empezar(async () => {
      const resultado = await generarCodigoTelegramAction();
      if (!resultado.ok) {
        toast.error(resultado.error);
        return;
      }
      setCodigo(resultado.data);
      // Tras un `await` el navegador puede frenar el esquema `tg://`: por eso
      // el enlace https de abajo queda siempre a la vista como respaldo.
      abrirEnlaceDeApp(resultado.data.enlaceApp);
    });
  }

  return (
    <section
      aria-label="Conectar Telegram"
      className="rounded-xl border border-[#C5A55A]/40 bg-zinc-900/60 p-4"
    >
      <button
        type="button"
        onClick={conectar}
        disabled={pendiente}
        className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-[#C5A55A] px-4 py-4 text-sm font-bold uppercase tracking-wider text-black shadow-lg shadow-[#C5A55A]/20 transition-colors hover:bg-[#D4AF37] disabled:opacity-60"
      >
        <Send size={18} aria-hidden="true" />
        {pendiente
          ? "Preparando..."
          : "Conectar Telegram para compartir mi ubicación"}
      </button>
      <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
        Con Telegram te ven en el mapa aunque tengas el teléfono bloqueado o este
        portal cerrado. Se abrirá Telegram: toca Iniciar y listo.
      </p>
      {codigo ? (
        <div className="mt-3 space-y-2 border-t border-zinc-800 pt-3" role="status">
          <p className="text-[11px] leading-relaxed text-zinc-400">
            ¿No se abrió Telegram? Usa este enlace. Vale 10 minutos.
          </p>
          <a
            href={codigo.enlace}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C5A55A] underline-offset-4 hover:text-[#E8D5A3] hover:underline"
          >
            <ExternalLink size={14} aria-hidden="true" />
            Abrir Telegram
          </a>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="ml-4 min-h-11 text-xs font-bold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
          >
            Ya lo conecté
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** Abre el esquema `tg://` con un clic sobre un enlace, que los telefonos tratan como un toque. */
function abrirEnlaceDeApp(url: string) {
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.click();
}

function Compartiendo({
  estado,
  enlace,
}: {
  estado: UbicacionTelegram;
  enlace: string | null;
}) {
  return (
    <section
      aria-label="Ubicación por Telegram"
      className="flex items-center gap-3 rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3"
    >
      <MapPin size={18} className="shrink-0 text-emerald-400" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
          Compartiendo por Telegram
        </p>
        <p className="mt-0.5 text-[11px] text-zinc-400">
          {hace(estado.minutosSinNoticias)}
        </p>
      </div>
      {enlace ? <AbrirTelegram enlace={enlace} /> : null}
    </section>
  );
}

function SinCompartir({
  estado,
  enlace,
}: {
  estado: UbicacionTelegram;
  enlace: string | null;
}) {
  const pasos = [
    "Adjuntar (el clip)",
    "Ubicación",
    "Compartir ubicación en tiempo real",
    "Hasta que la desactive",
  ];
  return (
    <section
      aria-label="Falta tu ubicación por Telegram"
      className="rounded-xl border-2 border-[#D4AF37] bg-zinc-900/70 p-4"
    >
      <div className="flex items-start gap-3">
        <MapPinOff size={18} className="mt-0.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#E8D5A3]">
            Comparte tu ubicación en Telegram
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
            {motivoDe(estado)}
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-zinc-200">
            {pasos.map((paso) => (
              <li key={paso}>{paso}</li>
            ))}
          </ol>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
            Si ya la compartes, toca Enviar ubicación actual en el bot.
          </p>
          {enlace ? (
            <div className="mt-3">
              <AbrirTelegram enlace={enlace} grande />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Bloqueado({ enlace }: { enlace: string | null }) {
  return (
    <section
      aria-label="Telegram bloqueado"
      className="rounded-xl border border-red-900/60 bg-red-950/20 p-4"
    >
      <div className="flex items-start gap-3">
        <TriangleAlert size={18} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-red-300">
            Desbloquea el bot de Telegram
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
            Bloqueaste el bot y no podemos recibir tu ubicación ni avisarte. Abre
            el chat, toca Desbloquear y vuelve a compartir tu ubicación.
          </p>
          {enlace ? (
            <div className="mt-3">
              <AbrirTelegram enlace={enlace} grande />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function AbrirTelegram({ enlace, grande = false }: { enlace: string; grande?: boolean }) {
  return (
    <a
      href={enlace}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#C5A55A]/60 px-4 text-xs font-bold uppercase tracking-wider text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black ${
        grande ? "w-full" : ""
      }`}
    >
      <ExternalLink size={14} aria-hidden="true" />
      Abrir Telegram
    </a>
  );
}

function hace(minutos: number | null): string {
  if (minutos === null) return "Sin noticias todavía";
  if (minutos < 1) return "Actualizada hace menos de un minuto";
  return `Actualizada hace ${minutos} min`;
}

function motivoDe(estado: UbicacionTelegram): string {
  switch (estado.motivo) {
    case "detenida":
      return "Dejaste de compartirla. Vuelve a activarla para que te asignen viajes.";
    case "vencida":
      return "La ubicación en tiempo real que activaste ya terminó. Actívala de nuevo.";
    case "sin_noticias":
      return "No estamos recibiendo tu ubicación desde hace un rato.";
    default:
      return "Todavía no recibimos tu ubicación. Sin ella no podemos asignarte chofer.";
  }
}
