"use client";

import { useState } from "react";
import { Banknote, Check } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/calculations";
import { resumirEfectivoPendiente } from "@/lib/efectivo-pendiente";
import {
  closeJefeCashObligation,
  registerJefeCashPayment,
} from "@/lib/actions/jefe-panel";
import type { CashObligationSummary } from "@/lib/types";

export default function CashDeliveryPanel({
  summary,
  pending,
  run,
}: {
  summary: CashObligationSummary;
  pending: boolean;
  run: (action: () => Promise<{ success: boolean; error?: string }>) => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const money = formatCurrency;
  const groups = Object.values(
    summary.obligations
      .filter((item) => item.status === "pending")
      .reduce<Record<string, typeof summary.obligations>>((result, item) => {
        (result[item.employeeId] ??= []).push(item);
        return result;
      }, {}),
  );
  if (!groups.length)
    return (
      <div className="rounded-2xl border border-dashed border-zinc-800 py-20 text-center text-sm text-zinc-500">
        No hay entregas de efectivo pendientes.
      </div>
    );

  const provisionalTotal = summary.provisionalTotal ?? 0;
  const servicios = groups.reduce(
    (total, obligations) => total + obligations.length,
    0,
  );

  return (
    <section className="flex flex-col gap-3">
      {/* El total es la cifra que el jefe viene a ver: va solo y arriba, no
          escondido dentro del titulo de la seccion. */}
      <header className="flex items-center justify-between gap-4 rounded-2xl border border-[#C5A55A]/40 bg-[#C5A55A]/[0.07] px-4 py-3.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8B7635]">
            Pendiente por entregar
          </p>
          <p className="mt-1 font-heading text-3xl font-semibold tabular-nums text-[#E8D5A3]">
            {money(summary.total)}
          </p>
          {provisionalTotal > 0 ? (
            <p className="mt-1 text-[11px] text-[#E8D5A3]">
              Provisional, sin abonar: {money(provisionalTotal)}
            </p>
          ) : null}
          <p className="mt-1.5 text-[11px] text-zinc-500">
            {groups.length} {groups.length === 1 ? "empleada" : "empleadas"} ·{" "}
            {servicios} {servicios === 1 ? "servicio" : "servicios"}
          </p>
        </div>
        <Banknote size={26} className="shrink-0 text-[#8B7635]" />
      </header>

      {groups.map((obligations) => {
        const employeeId = obligations[0].employeeId;
        const employeeName =
          summary.employees.find((item) => item.id === employeeId)?.name ||
          "Empleada";
        // Exigible y provisional por separado, igual que el encabezado y el
        // portal: lo provisional todavia puede cambiar y no admite abono.
        const { exigible: balance, provisional } =
          resumirEfectivoPendiente(obligations);
        const hasProvisional = provisional > 0;
        const sinExigible = balance <= 0;
        return (
          <article
            key={employeeId}
            className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-heading text-xl font-semibold">
                  {employeeName}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {obligations.length}{" "}
                  {obligations.length === 1
                    ? "servicio pendiente"
                    : "servicios pendientes"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <span className="font-heading text-xl font-semibold tabular-nums text-[#E8D5A3]">
                  {money(balance)}
                </span>
                {hasProvisional ? (
                  <p className="mt-0.5 text-[10px] tabular-nums text-zinc-500">
                    Provisional {money(provisional)}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Cada servicio en dos lineas. Antes eran tres columnas a 12px que
                en el telefono se aplastaban unas contra otras. */}
            <div className="mt-3 overflow-hidden rounded-xl border border-zinc-900 bg-black/50">
              {obligations.map((item) => (
                <div
                  key={item.id}
                  className="border-b border-zinc-900 px-3 py-2.5 last:border-b-0"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold tabular-nums text-zinc-200">
                        {item.serviceId ? `Servicio ${item.serviceId.slice(-6).toUpperCase()}` : "Sin servicio asociado"}
                      </p>
                      <p className="mt-1 truncate text-[10px] tabular-nums text-zinc-500">
                        Cobrado {money(Number(item.customerTotal))} · Ubers -
                        {money(Number(item.uberDeduction))}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="text-sm font-bold tabular-nums text-white">
                        {money(Number(item.amount) - Number(item.paidAmount))}
                      </span>
                      <button
                        type="button"
                        disabled={pending || item.calculationStatus !== "ready"}
                        onClick={() =>
                          run(() => closeJefeCashObligation(item.id))
                        }
                        aria-label={item.serviceId ? `Marcar el servicio ${item.serviceId.slice(-6).toUpperCase()} como entregado` : "Marcar la obligación sin servicio como entregada"}
                        title="Marcar como entregado"
                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#C5A55A]/50 text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:border-zinc-800 disabled:text-zinc-700 disabled:hover:bg-transparent"
                      >
                        <Check size={17} />
                      </button>
                    </div>
                  </div>
                  {item.calculationStatus === "provisional" && (
                    <p className="mt-2 text-[11px] text-[#E8D5A3]">
                      Provisional: {item.pendingReason}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-3 flex gap-2">
              <input
                aria-label="Monto recibido"
                disabled={sinExigible}
                value={amounts[employeeId] || ""}
                onChange={(event) =>
                  setAmounts({ ...amounts, [employeeId]: event.target.value })
                }
                inputMode="decimal"
                placeholder={
                  sinExigible ? "Confirma los Ubers pendientes" : "Monto recibido"
                }
                className="h-12 min-w-0 flex-1 rounded-xl border border-zinc-800 bg-black px-3 text-sm outline-none focus:border-[#C5A55A] disabled:text-zinc-700"
              />
              <button
                type="button"
                disabled={pending || sinExigible}
                onClick={() => {
                  const amount = Number(amounts[employeeId]);
                  if (!Number.isFinite(amount) || amount <= 0)
                    return toast.error("Ingresa un monto válido");
                  run(async () => {
                    const resultado = await registerJefeCashPayment(
                      employeeId,
                      amount,
                    );
                    // Si queda el monto, un segundo toque repite el abono.
                    if (resultado.success)
                      setAmounts((previo) => ({ ...previo, [employeeId]: "" }));
                    return resultado;
                  });
                }}
                className="h-12 shrink-0 rounded-xl border border-[#C5A55A] px-4 text-xs font-bold uppercase tracking-wider text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-50"
              >
                Abonar
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
