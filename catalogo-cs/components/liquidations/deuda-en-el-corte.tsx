"use client";

import { useEffect, useState } from "react";

import { getDebts } from "@/app/admin/liquidations/actions";
import { formatCurrency } from "@/lib/calculations";
import type { LiquidationDebt } from "./types";

const aCentavos = (valor: number) => Math.round(valor * 100);

/**
 * Cuanto se queda debiendo la empleada y cuanto de su paga de la semana se
 * destina a saldarlo.
 *
 * El admin desliza el porcentaje antes de confirmar el corte; abajo se ve en
 * pesos que parte va a la deuda, que parte se le entrega y cuanto le queda por
 * pagar. El importe nunca pasa del saldo: con una deuda chica, aunque pida el
 * 100 %, solo se descuenta lo que debe. Ya confirmado el corte, solo muestra lo
 * que se descontó.
 */
export default function DeudaEnElCorte({
  employeeId,
  disponible,
  confirmado,
  descontado,
  porcentajeConfirmado,
  porcentaje,
  onPorcentaje,
}: {
  employeeId: string;
  /** Paga bruta menos el efectivo compensado: sobre esto se aplica el porcentaje. */
  disponible: number;
  confirmado: boolean;
  descontado: number;
  porcentajeConfirmado: number;
  porcentaje: number;
  onPorcentaje: (valor: number) => void;
}) {
  const [saldo, setSaldo] = useState<number | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let activo = true;
    setSaldo(null);
    setFallo(false);
    getDebts(employeeId)
      .then((deudas: LiquidationDebt[]) => {
        if (!activo) return;
        const centavos = deudas
          .filter((deuda) => deuda.status === "pending")
          .reduce((suma, deuda) => suma + aCentavos(deuda.remainingAmount), 0);
        setSaldo(centavos / 100);
      })
      .catch(() => {
        if (activo) setFallo(true);
      });
    return () => {
      activo = false;
    };
  }, [employeeId, confirmado]);

  if (fallo) {
    return (
      <p className="mt-5 text-xs text-red-400">
        No se pudo leer la deuda de la empleada. Recarga la página antes de confirmar.
      </p>
    );
  }
  if (saldo === null) {
    return <p className="mt-5 text-xs text-zinc-500">Leyendo deuda...</p>;
  }

  const disponibleCentavos = Math.max(0, aCentavos(disponible));
  const saldoCentavos = aCentavos(saldo);
  // Mismo cálculo que el servidor: entero y truncado hacia abajo.
  const aLaDeuda = Math.min(
    Math.floor((disponibleCentavos * porcentaje) / 100),
    saldoCentavos,
  );
  const entrega = disponibleCentavos - aLaDeuda;
  const sinDeuda = saldoCentavos === 0 && !confirmado;

  return (
    <section
      aria-label="Deuda con la empresa"
      className="mt-5 space-y-3 rounded-2xl border border-zinc-800 bg-black/40 p-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
          Deuda con la empresa
        </h3>
        <p className="font-heading text-2xl font-semibold text-white tabular-nums">
          {formatCurrency(saldo)}
        </p>
      </div>

      {confirmado ? (
        <p className="text-xs text-zinc-400">
          {descontado > 0
            ? `De este corte se descontaron ${formatCurrency(descontado)} (${porcentajeConfirmado} % de su paga) para saldar la deuda.`
            : "De este corte no se descontó nada para la deuda."}
        </p>
      ) : sinDeuda ? (
        <p className="text-xs text-zinc-500">Esta empleada no tiene deuda abierta.</p>
      ) : (
        <>
          <label className="block text-xs text-zinc-400">
            <span className="mb-2 flex items-center justify-between">
              <span>Destinar de su paga a liquidar la deuda</span>
              <span className="font-semibold text-[#E8D5A3] tabular-nums">{porcentaje} %</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={porcentaje}
              onChange={(e) => onPorcentaje(Number(e.target.value))}
              aria-valuetext={`${porcentaje} por ciento de la paga`}
              className="h-11 w-full cursor-pointer accent-[#C5A55A]"
            />
          </label>

          <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-zinc-500">A la deuda</dt>
              <dd className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                {formatCurrency(aLaDeuda / 100)}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Se le entrega</dt>
              <dd className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                {formatCurrency(entrega / 100)}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Deuda restante</dt>
              <dd className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                {formatCurrency((saldoCentavos - aLaDeuda) / 100)}
              </dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
