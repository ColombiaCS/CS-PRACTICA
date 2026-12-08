"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";

import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { useModalAccesible } from "@/hooks/useModalAccesible";
import {
  quitarPersonaAction,
  reactivarPersonaAction,
} from "@/lib/actions/baja-de-personas";
import type { ResultadoDeBaja, TipoDePersona } from "@/lib/baja-de-personas";
import { cn } from "@/lib/utils";

type Exito = Extract<ResultadoDeBaja, { ok: true }>;

interface Props {
  tipo: TipoDePersona;
  /** Id en la ruta que corresponde al tipo: modelo, chofer o usuario. */
  id: string;
  nombre: string;
  /** Si trae fecha, la persona esta de baja y el boton ofrece reactivarla. */
  dadoDeBajaAt?: string | null;
  /** Se llama con lo que paso (eliminado, baja o reactivada) para refrescar. */
  onResultado: (resultado: Exito) => void;
  className?: string;
}

/**
 * Boton para quitar a una persona del sistema, o devolverla si esta de baja.
 *
 * El panel no decide si se borra o se da de baja: lo decide el backend segun el
 * historial, y aqui solo se explica el resultado en español. Por eso el texto
 * del dialogo dice "se elimina si no dejo historial" y no promete una cosa u
 * otra. Siempre pide motivo (minimo 10 caracteres), que queda en la bitacora.
 */
export default function QuitarOReactivarPersona({
  tipo,
  id,
  nombre,
  dadoDeBajaAt,
  onResultado,
  className,
}: Props) {
  const [abierto, setAbierto] = useState(false);
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tituloId = useId();
  const descripcionId = useId();
  const reactivando = Boolean(dadoDeBajaAt);

  const cerrar = () => {
    if (pendiente) return;
    setAbierto(false);
    setError(null);
  };
  const panel = useModalAccesible<HTMLDivElement>({ onCerrar: cerrar });

  async function confirmar(motivo: string): Promise<boolean> {
    setPendiente(true);
    setError(null);
    const resultado = reactivando
      ? await reactivarPersonaAction(tipo, id, motivo)
      : await quitarPersonaAction(tipo, id, motivo);
    setPendiente(false);
    if (!resultado.ok) {
      setError(resultado.error);
      return false;
    }
    setAbierto(false);
    onResultado(resultado);
    return true;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={cn(
          "text-xs font-bold tracking-wider uppercase whitespace-nowrap transition-colors",
          reactivando
            ? "text-[#E8D5A3] hover:text-white"
            : "text-zinc-500 hover:text-red-400",
          className,
        )}
      >
        {reactivando ? "Reactivar" : "Eliminar"}
      </button>
      {abierto &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onClick={(evento) => evento.target === evento.currentTarget && cerrar()}
          >
            <div
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-labelledby={tituloId}
              aria-describedby={descripcionId}
              className="w-full max-w-sm border border-zinc-800 bg-black shadow-2xl"
            >
              <div className="border-b border-zinc-800/60 px-6 pb-5 pt-6">
                <h3
                  id={tituloId}
                  className="font-heading text-xl font-semibold leading-snug tracking-tight text-white"
                >
                  {reactivando
                    ? `Reactivar a "${nombre}"`
                    : `Quitar a "${nombre}"`}
                </h3>
                <p
                  id={descripcionId}
                  className="mt-2 text-xs font-light leading-relaxed text-zinc-500"
                >
                  {reactivando
                    ? "Recupera su acceso. Su historial y su dinero siguen intactos; deberá abrir su jornada para recibir asignaciones."
                    : "Si no tiene historial se elimina por completo. Si lo tiene, se da de baja: pierde el acceso y deja de aparecer en el catálogo y en las asignaciones, pero su historial y su dinero se conservan, y podrás reactivarla."}
                </p>
              </div>
              <div className="px-6 py-5">
                <ConfirmarConMotivo
                  pregunta={
                    reactivando
                      ? "Por qué se reactiva"
                      : "Por qué se quita del sistema"
                  }
                  etiquetaConfirmar={reactivando ? "Reactivar" : "Continuar"}
                  tono={reactivando ? "dorado" : "peligro"}
                  pendiente={pendiente}
                  onConfirmar={confirmar}
                  onCancelar={cerrar}
                />
                {error && (
                  <p
                    role="alert"
                    className="mt-3 border border-red-500/40 bg-red-950/40 px-3 py-2 text-[12px] leading-relaxed text-red-300"
                  >
                    {error}
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
