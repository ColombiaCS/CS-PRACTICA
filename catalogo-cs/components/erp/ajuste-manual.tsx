"use client";

import { useId, useState } from "react";

import { Panel } from "@/components/erp/primitives";
import { MOTIVO_MINIMO } from "@/components/erp/confirmar-con-motivo";

/**
 * Ajuste manual con signo y motivo, para una modelo o un chofer.
 *
 * Los bonos y los pagos hechos por fuera no son un concepto aparte: son un
 * ajuste a favor o en contra. El importe se captura siempre en positivo y la
 * direccion se elige aparte, para que nadie tenga que acertar con un signo
 * menos. `onGuardar` recibe el importe ya con signo y devuelve `false` si el
 * servidor lo rechazo, para que el formulario conserve lo escrito.
 */
export default function AjusteManual({
  titulo,
  subtitulo,
  onGuardar,
  pendiente = false,
}: {
  titulo: string;
  subtitulo: string;
  onGuardar: (importe: number, motivo: string) => Promise<boolean | void>;
  pendiente?: boolean;
}) {
  const id = useId();
  const [monto, setMonto] = useState("");
  const [sentido, setSentido] = useState<"favor" | "contra">("favor");
  const [motivo, setMotivo] = useState("");
  const [intentado, setIntentado] = useState(false);

  const cantidad = Number(monto);
  const montoValido = Number.isFinite(cantidad) && cantidad > 0;
  const motivoValido = motivo.trim().length >= MOTIVO_MINIMO;
  const hayError = intentado && (!montoValido || !motivoValido);

  async function guardar() {
    setIntentado(true);
    if (!montoValido || !motivoValido) return;
    const resultado = await onGuardar(
      sentido === "favor" ? cantidad : -cantidad,
      motivo.trim(),
    );
    if (resultado === false) return;
    setMonto("");
    setMotivo("");
    setIntentado(false);
  }

  return (
    <Panel title={titulo} subtitle={subtitulo}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1" htmlFor={`${id}-monto`}>
            <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
              Importe
            </span>
            <input
              id={`${id}-monto`}
              value={monto}
              onChange={(evento) => setMonto(evento.target.value)}
              inputMode="decimal"
              placeholder="0"
              aria-invalid={intentado && !montoValido}
              className="w-32 rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] tabular-nums text-zinc-100 outline-none focus:border-[#C5A55A]/50 aria-[invalid=true]:border-red-400/60"
            />
          </label>
          <label className="flex flex-col gap-1" htmlFor={`${id}-sentido`}>
            <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
              Sentido
            </span>
            <select
              id={`${id}-sentido`}
              value={sentido}
              onChange={(evento) =>
                setSentido(evento.target.value as "favor" | "contra")
              }
              className="min-h-[38px] rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-100 outline-none focus:border-[#C5A55A]/50"
            >
              <option value="favor">A su favor</option>
              <option value="contra">En su contra</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1" htmlFor={`${id}-motivo`}>
          <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
            Motivo
          </span>
          <textarea
            id={`${id}-motivo`}
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            rows={2}
            maxLength={2000}
            aria-invalid={intentado && !motivoValido}
            aria-describedby={`${id}-error`}
            className="rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-200 outline-none focus:border-[#C5A55A]/50 aria-[invalid=true]:border-red-400/60"
          />
        </label>
        <p
          id={`${id}-error`}
          role={hayError ? "alert" : undefined}
          className={hayError ? "text-[11px] text-red-400" : "text-[11px] text-zinc-600"}
        >
          {intentado && !montoValido
            ? "Escribe un importe mayor que cero."
            : intentado && !motivoValido
              ? `Escribe un motivo de al menos ${MOTIVO_MINIMO} caracteres.`
              : `El motivo es obligatorio (mínimo ${MOTIVO_MINIMO} caracteres) y queda en la bitácora.`}
        </p>

        <div>
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={pendiente}
            aria-busy={pendiente}
            className="min-h-11 rounded-xl border border-[#C5A55A]/50 px-4 py-2 text-[12px] font-semibold text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-40"
          >
            Registrar ajuste
          </button>
        </div>
      </div>
    </Panel>
  );
}
