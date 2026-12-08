"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, Smartphone, X } from "lucide-react";

import { useTurnoDePrimerUsoLibre } from "@/components/tutorial/TurnoDePrimerUso";
import { useAvisosPush } from "@/hooks/useAvisosPush";
import { cn } from "@/lib/utils";

/**
 * Marca del descarte en `localStorage`. Guarda el id de la sesion del
 * navegador en que se cerro la tarjeta, no un "para siempre": al abrir la
 * aplicacion otra vez (otra sesion) vuelve a salir mientras siga sin activar.
 */
const CLAVE_DESCARTE = "cs.avisos.descartado";
const CLAVE_SESION = "cs.avisos.sesion";

function idDeSesion(): string | null {
  try {
    let id = window.sessionStorage.getItem(CLAVE_SESION);
    if (!id) {
      id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.sessionStorage.setItem(CLAVE_SESION, id);
    }
    return id;
  } catch {
    return null;
  }
}

function descartadaEnEstaSesion(): boolean {
  try {
    const sesion = idDeSesion();
    return sesion !== null && window.localStorage.getItem(CLAVE_DESCARTE) === sesion;
  } catch {
    return false;
  }
}

function recordarDescarte() {
  try {
    const sesion = idDeSesion();
    if (sesion) window.localStorage.setItem(CLAVE_DESCARTE, sesion);
  } catch {
    // Sin almacenamiento el descarte vale solo mientras la tarjeta siga montada.
  }
}

/**
 * Tarjeta que invita a activar las notificaciones al entrar a la aplicacion.
 *
 * El permiso del navegador solo se puede pedir desde un gesto del usuario, asi
 * que no se pide al cargar: se muestra esta tarjeta y el boton hace todo el
 * flujo (permiso, suscripcion y registro del dispositivo) en un toque.
 *
 * No pinta nada si el navegador no soporta push, si este dispositivo ya esta
 * activo o si el usuario la cerro en esta sesion. Va dentro del flujo de la
 * pagina y no fija abajo, para no tapar la barra de navegacion de los paneles.
 */
export default function TarjetaActivarAvisos({
  conAreaSegura = false,
  className,
}: {
  /** Reserva el hueco de la muesca arriba, para portales sin cabecera propia. */
  conAreaSegura?: boolean;
  className?: string;
}) {
  const { estado, ocupado, activar } = useAvisosPush();
  // En el primer inicio de personal el tutorial va antes que esta invitacion.
  const turnoLibre = useTurnoDePrimerUsoLibre();
  const [revisada, setRevisada] = useState(false);
  const [descartada, setDescartada] = useState(false);

  useEffect(() => {
    setDescartada(descartadaEnEstaSesion());
    setRevisada(true);
  }, []);

  const cerrar = useCallback(() => {
    setDescartada(true);
    recordarDescarte();
  }, []);

  if (!turnoLibre || !revisada || descartada) return null;
  if (
    estado !== "sin-activar" &&
    estado !== "denegado" &&
    estado !== "requiere-instalacion"
  ) {
    return null;
  }

  const Icono =
    estado === "denegado" ? BellOff : estado === "requiere-instalacion" ? Smartphone : Bell;

  return (
    <section
      aria-label="Notificaciones"
      className={cn(
        "mx-auto w-full max-w-3xl px-4 pb-3",
        conAreaSegura
          ? "pt-[max(0.75rem,env(safe-area-inset-top))]"
          : "pt-3",
        className,
      )}
    >
      <div className="relative flex gap-3 rounded-xl border border-[#C5A55A]/40 bg-zinc-950 p-4 pr-14">
        <Icono size={20} className="mt-0.5 shrink-0 text-[#C5A55A]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {estado === "sin-activar" && (
            <>
              <h2 className="font-heading text-base font-semibold text-white">
                Activa las notificaciones
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Recibe nuevos servicios, mensajes y alertas aunque la aplicación esté cerrada.
              </p>
              <button
                type="button"
                disabled={ocupado}
                aria-busy={ocupado}
                onClick={() => void activar()}
                className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#C5A55A] px-4 text-xs font-bold uppercase tracking-wider text-black transition-colors hover:bg-[#E8D5A3] disabled:opacity-50 sm:w-auto"
              >
                <Bell size={14} aria-hidden="true" /> Activar notificaciones
              </button>
            </>
          )}
          {estado === "denegado" && (
            <>
              <h2 className="font-heading text-base font-semibold text-white">
                Las notificaciones están bloqueadas
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Para recibirlas, abre los ajustes del sitio en tu navegador (el candado junto a la
                dirección, o los ajustes de la aplicación en tu teléfono), cambia Notificaciones a
                Permitir y recarga la página.
              </p>
            </>
          )}
          {estado === "requiere-instalacion" && (
            <>
              <h2 className="font-heading text-base font-semibold text-white">
                Instala la aplicación para recibir notificaciones
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                En iPhone y iPad las notificaciones solo funcionan con la aplicación instalada.
                Abre esta página en Safari, pulsa Compartir y elige Agregar a pantalla de inicio;
                después ábrela desde su ícono y activa las notificaciones.
              </p>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={cerrar}
          aria-label="Cerrar aviso de notificaciones"
          className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:text-white"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
