"use client";

import { useState, useTransition } from "react";

import type { EstadoDeAcceso } from "@/lib/acceso-cliente";
import {
  cambiarAccesoAction,
  type AccionDeAcceso,
} from "@/lib/actions/acceso-clientes";
import { StatusBadge, type BadgeTone } from "@/components/erp/primitives";

/** Etiquetas para el equipo: aqui si se dice "rechazado", el cliente no lo lee. */
export const ETIQUETA_DE_ESTADO: Record<EstadoDeAcceso, string> = {
  concedido: "Concedido",
  en_espera: "En espera",
  rechazado: "Rechazado",
  revocado: "Revocado",
};

export const TONO_DE_ESTADO: Record<EstadoDeAcceso, BadgeTone> = {
  concedido: "green",
  en_espera: "amber",
  rechazado: "red",
  revocado: "red",
};

export const ETIQUETA_DE_ACCION: Record<AccionDeAcceso, string> = {
  conceder: "Conceder",
  rechazar: "Rechazar",
  revocar: "Revocar",
};

/** Acciones que admite cada estado: la misma tabla que el backend (409 si no). */
export const ACCIONES_POR_ESTADO: Record<EstadoDeAcceso, AccionDeAcceso[]> = {
  en_espera: ["conceder", "rechazar"],
  rechazado: ["conceder"],
  revocado: ["conceder"],
  concedido: ["revocar"],
};

export const ETIQUETA_DE_ORIGEN: Record<string, string> = {
  historico: "Cliente anterior",
  registro_abierto: "Registro abierto",
  solicitud: "Solicitud",
  referido: "Con código de referido",
  manual: "Decisión del admin",
};

export function InsigniaDeAcceso({ estado }: { estado: EstadoDeAcceso }) {
  return (
    <StatusBadge tone={TONO_DE_ESTADO[estado]}>
      {ETIQUETA_DE_ESTADO[estado]}
    </StatusBadge>
  );
}

/**
 * Formulario de una decision de acceso: el motivo es obligatorio y queda en la
 * bitacora con quien lo escribio. Revocar a alguien con un servicio en curso
 * exige una segunda confirmacion explicita (el backend responde 409).
 */
export function FormularioDeCambio({
  clienteId,
  accion,
  onListo,
  onCancelar,
}: {
  clienteId: string;
  accion: AccionDeAcceso;
  onListo: (estado: EstadoDeAcceso) => void;
  onCancelar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const [servicioEnCurso, setServicioEnCurso] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [pendiente, startTransition] = useTransition();

  function enviar() {
    setError("");
    startTransition(async () => {
      const resultado = await cambiarAccesoAction(
        clienteId,
        accion,
        motivo.trim(),
        confirmado,
      );
      if (resultado.ok) {
        onListo(resultado.estado);
        return;
      }
      setError(resultado.error);
      setServicioEnCurso(Boolean(resultado.servicioEnCurso));
    });
  }

  const sinMotivo = motivo.trim().length < 5;

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl border border-zinc-800 bg-black/40 p-3">
      <textarea
        aria-label={`Motivo para ${ETIQUETA_DE_ACCION[accion].toLowerCase()}`}
        value={motivo}
        onChange={(evento) => setMotivo(evento.target.value)}
        rows={2}
        maxLength={500}
        placeholder="Motivo (queda en la bitácora)"
        className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
      />
      {servicioEnCurso ? (
        <label className="flex items-start gap-2 text-xs text-amber-300">
          <input
            type="checkbox"
            checked={confirmado}
            onChange={(evento) => setConfirmado(evento.target.checked)}
            className="mt-0.5"
          />
          Confirmo que quiero revocar el acceso aunque tenga un servicio en
          curso.
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={enviar}
          disabled={pendiente || sinMotivo || (servicioEnCurso && !confirmado)}
          className="min-h-11 rounded-xl bg-[#C5A55A] px-4 text-xs font-bold uppercase tracking-[0.14em] text-black transition-colors hover:bg-[#D4AF37] disabled:opacity-40"
        >
          {pendiente
            ? "Guardando..."
            : `Confirmar: ${ETIQUETA_DE_ACCION[accion].toLowerCase()}`}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          disabled={pendiente}
          className="min-h-11 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:text-white disabled:opacity-40"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
