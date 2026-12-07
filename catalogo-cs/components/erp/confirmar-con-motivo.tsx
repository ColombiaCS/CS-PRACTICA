"use client";

import { useId, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Un motivo corto no explica nada: es lo que distingue una correccion de un
 * descuadre. El backend exige lo mismo (10 caracteres) en toda correccion de
 * dinero, asi que la pantalla lo valida antes de mandarlo.
 */
export const MOTIVO_MINIMO = 10;

/**
 * Formulario de confirmacion con motivo obligatorio.
 *
 * Reemplaza los `window.prompt` y los "Sí, deshacer" sueltos: cualquier
 * correccion de dinero --deshacer una liquidacion, un abono o una deuda--
 * pide por que, y ese texto viaja al asiento de auditoria. Quien lo usa
 * decide cuando mostrarlo (con su propio boton y su propio estado) y recibe el
 * motivo ya recortado; si `onConfirmar` devuelve `false` el formulario se
 * queda abierto con lo escrito.
 *
 * El error de motivo corto solo aparece despues del primer intento de
 * confirmar, no mientras se escribe.
 */
export default function ConfirmarConMotivo({
  pregunta,
  etiquetaConfirmar,
  onConfirmar,
  onCancelar,
  pendiente = false,
  tono = "peligro",
  className,
}: {
  /** Etiqueta del campo: por que se hace esta correccion. */
  pregunta: string;
  etiquetaConfirmar: string;
  onConfirmar: (motivo: string) => void | boolean | Promise<void | boolean>;
  onCancelar: () => void;
  pendiente?: boolean;
  tono?: "peligro" | "dorado";
  className?: string;
}) {
  const id = useId();
  const [motivo, setMotivo] = useState("");
  const [intentado, setIntentado] = useState(false);

  const texto = motivo.trim();
  const corto = texto.length < MOTIVO_MINIMO;
  const mostrarError = intentado && corto;

  async function confirmar() {
    setIntentado(true);
    if (corto) return;
    await onConfirmar(texto);
  }

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <label htmlFor={id} className="text-[12px] text-zinc-400">
        {pregunta}
      </label>
      <textarea
        id={id}
        value={motivo}
        onChange={(evento) => setMotivo(evento.target.value)}
        rows={2}
        maxLength={2000}
        aria-invalid={mostrarError}
        aria-describedby={`${id}-ayuda`}
        className="rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-200 outline-none focus:border-[#C5A55A]/50 aria-[invalid=true]:border-red-400/60"
      />
      <p
        id={`${id}-ayuda`}
        role={mostrarError ? "alert" : undefined}
        className={cn(
          "text-[11px]",
          mostrarError ? "text-red-400" : "text-zinc-600",
        )}
      >
        {mostrarError
          ? `Escribe un motivo de al menos ${MOTIVO_MINIMO} caracteres.`
          : `Mínimo ${MOTIVO_MINIMO} caracteres. Queda en la bitácora.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pendiente}
          aria-busy={pendiente}
          onClick={() => void confirmar()}
          className={cn(
            "min-h-11 rounded-xl border px-4 py-2 text-[12px] font-semibold transition-colors disabled:opacity-50",
            tono === "peligro"
              ? "border-red-400/50 text-red-400 hover:bg-red-400 hover:text-black"
              : "border-[#C5A55A]/50 text-[#C5A55A] hover:bg-[#C5A55A] hover:text-black",
          )}
        >
          {etiquetaConfirmar}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="min-h-11 rounded-xl border border-zinc-800 px-4 py-2 text-[12px] text-zinc-400 hover:text-zinc-200"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
