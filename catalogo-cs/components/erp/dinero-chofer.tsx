"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";

import { Panel, StatusBadge } from "@/components/erp/primitives";
import CuentaLineal from "@/components/erp/cuenta-lineal";
import SelectorDeSemana from "@/components/erp/selector-de-semana";
import { estadoDeCorteDeChofer } from "@/components/erp/dinero-choferes";
import {
  payDriverSettlement,
  undoDriverSettlement,
} from "@/app/admin/transport/actions";
import { formatCurrency, formatDateTime } from "@/lib/calculations";
import { formatearRangoDeFechas } from "@/lib/locale";
import { rutasDeDinero } from "@/lib/rutas-de-dinero";
import type { DriverMoneyRow } from "@/components/erp/dinero/types";
import type { DriverLiquidationReport } from "@/components/liquidations/types";

/** Un motivo corto no explica nada: es lo que hace distinguir un ajuste de un descuadre. */
const MOTIVO_MINIMO = 10;

/**
 * Dinero de un chofer en una semana: lo que se le paga, de que esta hecho y los
 * viajes que lo componen.
 *
 * Sirve al perfil del chofer del panel de admin y a la pagina del auditor; el
 * auditor lo ve sin los botones de pagar y reabrir. La fila agregada sale del
 * mismo reporte que la lista, asi que las cifras de aqui y las de la pestana
 * Choferes no pueden discrepar.
 */
export default function DineroChofer({
  fila,
  reporte,
  startDate,
  endDate,
  esAdmin,
  soloLectura = false,
  rutaBase = "/admin",
}: {
  /** `null` si el chofer no tuvo viajes finalizados en la semana. */
  fila: DriverMoneyRow | null;
  reporte: DriverLiquidationReport;
  startDate: string;
  endDate: string;
  esAdmin: boolean;
  soloLectura?: boolean;
  rutaBase?: string;
}) {
  const [pendiente, iniciar] = useTransition();
  const [reabriendo, setReabriendo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const rutas = rutasDeDinero(rutaBase);
  const driverId = reporte.driver.id;

  const estado = estadoDeCorteDeChofer(
    fila?.status ?? reporte.weeklySettlement.status,
  );
  const pagado = (fila?.status ?? reporte.weeklySettlement.status) === "paid";
  const puedeOperar = esAdmin && !soloLectura;
  const totalPay = fila?.totalPay ?? reporte.weeklySettlement.totalPay;

  function pagar() {
    iniciar(async () => {
      try {
        await payDriverSettlement(driverId, startDate, endDate);
        toast.success("Corte marcado como pagado");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No fue posible cerrar el corte",
        );
      }
    });
  }

  function reabrir() {
    const texto = motivo.trim();
    if (texto.length < MOTIVO_MINIMO) {
      toast.error("Escribe un motivo un poco más completo.");
      return;
    }
    iniciar(async () => {
      try {
        await undoDriverSettlement(driverId, startDate, texto);
        setReabriendo(false);
        setMotivo("");
        toast.success("Semana reabierta. Los viajes vuelven a estar libres.");
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "No fue posible reabrir el corte",
        );
      }
    });
  }

  return (
    <section aria-label="Dinero del chofer" className="flex flex-col gap-6">
      <Link
        href={rutas.dinero(startDate, endDate, { pestana: "choferes" })}
        className="inline-flex w-fit items-center gap-1.5 py-1 text-[12px] text-zinc-500 transition-colors hover:text-[#C5A55A]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Volver a choferes
      </Link>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold text-[#E8D5A3]">
            Dinero de {reporte.driver.name}
          </h2>
          <p className="mt-1 text-[12px] text-zinc-500">
            Semana del {formatearRangoDeFechas(startDate, endDate)}
          </p>
        </div>
        <SelectorDeSemana
          startDate={startDate}
          endDate={endDate}
          hrefPara={(inicio, fin) => rutas.chofer(driverId, inicio, fin)}
        />
      </div>

      <Panel title="Se le paga" subtitle="Viajes de la semana menos multas">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-heading text-[40px] font-semibold leading-none tabular-nums text-[#E8D5A3]">
              {formatCurrency(totalPay)}
            </p>
            <div className="mt-3">
              <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>
            </div>
          </div>

          {puedeOperar ? (
            <div className="flex flex-wrap items-center gap-2">
              {!pagado ? (
                <button
                  type="button"
                  disabled={pendiente}
                  aria-busy={pendiente}
                  onClick={pagar}
                  className="min-h-11 rounded-xl border border-[#C5A55A]/50 px-4 py-2 text-[12px] font-semibold text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-50"
                >
                  Marcar pagado
                </button>
              ) : reabriendo ? null : (
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() => setReabriendo(true)}
                  className="min-h-11 rounded-xl border border-zinc-800 px-4 py-2 text-[12px] font-semibold text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white disabled:opacity-50"
                >
                  Reabrir semana
                </button>
              )}
            </div>
          ) : null}
        </div>

        {puedeOperar && pagado && reabriendo ? (
          <div className="mt-4 flex flex-col gap-2">
            <label
              htmlFor="motivo-reapertura"
              className="text-[12px] text-zinc-400"
            >
              ¿Por qué hay que reabrir esta semana?
            </label>
            <textarea
              id="motivo-reapertura"
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value)}
              rows={2}
              className="rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-200 outline-none focus:border-[#C5A55A]/50"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pendiente}
                aria-busy={pendiente}
                onClick={reabrir}
                className="min-h-11 rounded-xl border border-red-400/50 px-4 py-2 text-[12px] font-semibold text-red-400 transition-colors hover:bg-red-400 hover:text-black disabled:opacity-50"
              >
                Reabrir semana
              </button>
              <button
                type="button"
                onClick={() => {
                  setReabriendo(false);
                  setMotivo("");
                }}
                className="min-h-11 rounded-xl border border-zinc-800 px-4 py-2 text-[12px] text-zinc-400 hover:text-zinc-200"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel title="Cuenta de la semana">
        <CuentaLineal
          filas={[
            {
              clave: "ida",
              etiqueta: `Viajes de ida (${fila?.outboundCount ?? 0})`,
              signo: "+",
              importe: fila?.outboundAmount ?? 0,
            },
            {
              clave: "regreso",
              etiqueta: `Viajes de regreso (${fila?.returnCount ?? 0})`,
              signo: "+",
              importe: fila?.returnAmount ?? 0,
            },
            {
              clave: "multas",
              etiqueta: "Multas",
              signo: "-",
              importe: fila?.finesTotal ?? 0,
            },
          ]}
          total={{ etiqueta: "Se le paga", importe: totalPay }}
        />
      </Panel>

      <Panel
        title="Viajes"
        subtitle="Transporte interno finalizado en la semana"
      >
        {reporte.trips.length ? (
          <ul>
            {reporte.trips.map((viaje) => (
              <li
                key={viaje.id}
                className="flex items-baseline justify-between gap-3 border-b border-zinc-800/55 py-2.5 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="text-[13px] text-zinc-200">
                    {viaje.tipo === "ida" ? "Ida" : "Regreso"}
                    {viaje.zona ? ` - ${viaje.zona}` : ""}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {viaje.horaFinViaje
                      ? formatDateTime(viaje.horaFinViaje)
                      : "Sin hora de fin"}
                  </p>
                </div>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums text-zinc-100">
                  {formatCurrency(viaje.driverPayout)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-zinc-500">
            Sin viajes finalizados en esta semana.
          </p>
        )}
      </Panel>
    </section>
  );
}
