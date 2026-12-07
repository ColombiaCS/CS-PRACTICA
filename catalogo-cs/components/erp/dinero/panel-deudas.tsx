"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { esFallo } from "@/lib/fallo-de-accion";

import { Panel, StatusBadge } from "@/components/erp/primitives";
import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { formatCurrency, formatDate } from "@/lib/calculations";
import {
  abonarDeuda,
  corregirDeuda,
  crearDeuda,
  deshacerAbono,
  deshacerDeuda,
} from "@/app/admin/dinero/actions";
import type { LiquidationDebt } from "@/components/liquidations/types";

/**
 * Deudas de la empleada: prestamos y cargos que se le registraron.
 *
 * Cada deuda se despliega con sus abonos porque la pregunta que se hace el
 * administrador no es "cuanto debe" sino "por que debe eso": un saldo sin sus
 * movimientos no se puede discutir con ella, y discutirlo es justo lo que pasa
 * cuando el numero no le cuadra.
 */
export default function PanelDeudas({
  employeeId,
  deudas,
  esAdmin,
  soloLectura = false,
}: {
  employeeId: string;
  deudas: LiquidationDebt[];
  esAdmin: boolean;
  /** Perfil de auditor: se ocultan registrar, abonar y deshacer. */
  soloLectura?: boolean;
}) {
  const [pendiente, iniciar] = useTransition();
  const [monto, setMonto] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [abonos, setAbonos] = useState<Record<string, string>>({});
  const [abierta, setAbierta] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  // Abono cuyo borrado espera motivo, y deuda que se esta corrigiendo.
  const [quitandoAbono, setQuitandoAbono] = useState<string | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);
  const [nuevoMonto, setNuevoMonto] = useState("");
  const [nuevoConcepto, setNuevoConcepto] = useState("");

  const total = useMemo(
    () => deudas.reduce((suma, deuda) => suma + deuda.remainingAmount, 0),
    [deudas],
  );

  function registrar() {
    const cantidad = Number(monto);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    if (!descripcion.trim()) {
      toast.error("Describe de qué es la deuda");
      return;
    }
    iniciar(async () => {
      try {
        const resultado = await crearDeuda(employeeId, cantidad, descripcion.trim());
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setMonto("");
        setDescripcion("");
        toast.success("Deuda registrada");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo registrar",
        );
      }
    });
  }

  function abonar(debtId: string) {
    const cantidad = Number(abonos[debtId]);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    iniciar(async () => {
      try {
        const resultado = await abonarDeuda(employeeId, debtId, cantidad);
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setAbonos((previo) => ({ ...previo, [debtId]: "" }));
        toast.success(`Abonados ${formatCurrency(cantidad)}`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo abonar",
        );
      }
    });
  }

  function quitarDeuda(debtId: string, motivo: string) {
    iniciar(async () => {
      try {
        const resultado = await deshacerDeuda(employeeId, debtId, motivo);
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setConfirmando(null);
        toast.success("Deuda deshecha");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo deshacer",
        );
      }
    });
  }

  function quitarAbono(debtId: string, paymentId: string, motivo: string) {
    iniciar(async () => {
      try {
        const resultado = await deshacerAbono(
          employeeId,
          debtId,
          paymentId,
          motivo,
        );
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setQuitandoAbono(null);
        toast.success("Abono deshecho");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo deshacer",
        );
      }
    });
  }

  function empezarCorreccion(deuda: LiquidationDebt) {
    setCorrigiendo(deuda.id);
    setNuevoMonto(String(deuda.amount));
    setNuevoConcepto(deuda.description);
  }

  function corregir(deuda: LiquidationDebt, motivo: string) {
    const cantidad = Number(nuevoMonto);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    const cambios: { amount?: number; description?: string } = {};
    if (cantidad !== deuda.amount) cambios.amount = cantidad;
    if (nuevoConcepto.trim() && nuevoConcepto.trim() !== deuda.description) {
      cambios.description = nuevoConcepto.trim();
    }
    if (!Object.keys(cambios).length) {
      toast.error("No cambiaste ni el monto ni el concepto");
      return;
    }
    iniciar(async () => {
      try {
        const resultado = await corregirDeuda(
          employeeId,
          deuda.id,
          cambios,
          motivo,
        );
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setCorrigiendo(null);
        toast.success("Deuda corregida");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo corregir",
        );
      }
    });
  }

  return (
    <Panel
      title="Deudas"
      subtitle={
        total > 0 ? `${formatCurrency(total)} pendientes` : "Sin deuda viva"
      }
    >
      {soloLectura ? null : (
      <div className="flex flex-wrap items-end gap-2 border-b border-zinc-800 pb-5">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
            Monto
          </span>
          <input
            value={monto}
            onChange={(evento) => setMonto(evento.target.value)}
            inputMode="decimal"
            placeholder="0"
            className="w-32 rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] tabular-nums text-zinc-100 outline-none focus:border-[#C5A55A]/50"
          />
        </label>

        <label className="flex min-w-[10rem] flex-1 flex-col gap-1">
          <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
            Concepto
          </span>
          <input
            value={descripcion}
            onChange={(evento) => setDescripcion(evento.target.value)}
            placeholder="Préstamo, adelanto, cargo"
            className="w-full rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#C5A55A]/50"
          />
        </label>

        <button
          type="button"
          onClick={registrar}
          disabled={pendiente}
          aria-busy={pendiente}
          className="rounded-xl border border-[#C5A55A]/50 px-4 py-2 text-[12px] font-semibold text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-40"
        >
          Registrar deuda
        </button>
      </div>
      )}

      <div className="flex flex-col gap-3">
        {deudas.map((deuda) => {
          const desplegada = abierta === deuda.id;
          const saldada = deuda.remainingAmount <= 0;
          return (
            <div
              key={deuda.id}
              className="rounded-xl border border-zinc-800 bg-black/30"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-[13px] text-zinc-200">
                    {deuda.description}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Abierta el {formatDate(deuda.createdAt)} ·{" "}
                    {formatCurrency(deuda.paidAmount)} abonados de{" "}
                    {formatCurrency(deuda.amount)}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <StatusBadge tone={saldada ? "green" : "amber"}>
                    {saldada
                      ? "Saldada"
                      : `Debe ${formatCurrency(deuda.remainingAmount)}`}
                  </StatusBadge>

                  <button
                    type="button"
                    onClick={() => setAbierta(desplegada ? null : deuda.id)}
                    className="text-[12px] text-zinc-400 underline decoration-[#C5A55A]/40 underline-offset-4 hover:text-[#C5A55A]"
                  >
                    {desplegada ? "Cerrar" : "Ver movimientos"}
                  </button>
                </div>
              </div>

              {desplegada ? (
                <div className="border-t border-zinc-800 p-4">
                  {soloLectura ? null : (
                  <div className="flex flex-wrap items-end gap-2">
                    <input aria-label="Monto a abonar"
                      value={abonos[deuda.id] ?? ""}
                      onChange={(evento) =>
                        setAbonos((previo) => ({
                          ...previo,
                          [deuda.id]: evento.target.value,
                        }))
                      }
                      inputMode="decimal"
                      placeholder="Monto a abonar"
                      className="w-40 rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] tabular-nums text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#C5A55A]/50"
                    />
                    <button
                      type="button"
                      onClick={() => abonar(deuda.id)}
                      disabled={pendiente || saldada}
                      aria-busy={pendiente}
                      className="rounded-xl border border-zinc-700 px-3 py-2 text-[12px] text-zinc-200 transition-colors hover:border-[#C5A55A]/50 hover:text-[#C5A55A] disabled:opacity-40"
                    >
                      Abonar
                    </button>

                    {confirmando === deuda.id ||
                    corrigiendo === deuda.id ? null : (
                      <>
                        <button
                          type="button"
                          onClick={() => empezarCorreccion(deuda)}
                          disabled={!esAdmin}
                          className="text-[12px] text-zinc-400 underline decoration-[#C5A55A]/40 underline-offset-4 hover:text-[#C5A55A] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Corregir importe o concepto
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmando(deuda.id)}
                          disabled={!esAdmin}
                          className="text-[12px] text-zinc-400 underline decoration-zinc-700 underline-offset-4 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Deshacer la deuda entera
                        </button>
                      </>
                    )}
                  </div>
                  )}

                  {!soloLectura && confirmando === deuda.id ? (
                    <div className="mt-3">
                      <ConfirmarConMotivo
                        pregunta="¿Por qué se deshace esta deuda?"
                        etiquetaConfirmar="Confirmar borrado"
                        pendiente={pendiente}
                        onConfirmar={(motivo) => quitarDeuda(deuda.id, motivo)}
                        onCancelar={() => setConfirmando(null)}
                      />
                    </div>
                  ) : null}

                  {!soloLectura && corrigiendo === deuda.id ? (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
                            Importe (no menos de lo abonado)
                          </span>
                          <input
                            value={nuevoMonto}
                            onChange={(evento) => setNuevoMonto(evento.target.value)}
                            inputMode="decimal"
                            className="w-40 rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] tabular-nums text-zinc-100 outline-none focus:border-[#C5A55A]/50"
                          />
                        </label>
                        <label className="flex min-w-[10rem] flex-1 flex-col gap-1">
                          <span className="text-[11px] uppercase tracking-[0.08em] text-zinc-500">
                            Concepto
                          </span>
                          <input
                            value={nuevoConcepto}
                            onChange={(evento) =>
                              setNuevoConcepto(evento.target.value)
                            }
                            className="w-full rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[13px] text-zinc-100 outline-none focus:border-[#C5A55A]/50"
                          />
                        </label>
                      </div>
                      <ConfirmarConMotivo
                        pregunta="¿Por qué se corrige esta deuda?"
                        etiquetaConfirmar="Guardar corrección"
                        tono="dorado"
                        pendiente={pendiente}
                        onConfirmar={(motivo) => corregir(deuda, motivo)}
                        onCancelar={() => setCorrigiendo(null)}
                      />
                    </div>
                  ) : null}

                  <ul className="mt-4 flex flex-col gap-2">
                    {deuda.payments.map((pago) => (
                      <li
                        key={pago.id}
                        className="flex flex-wrap items-center justify-between gap-3 text-[12px]"
                      >
                        <span className="text-zinc-400">
                          {formatDate(pago.createdAt)}
                          {pago.note ? ` · ${pago.note}` : ""}
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="tabular-nums text-zinc-200">
                            {formatCurrency(pago.amount)}
                          </span>
                          {soloLectura ? null : (
                          pago.settlementId ? (
                            <span className="text-[11px] text-zinc-600">
                              Se deshace con la liquidación
                            </span>
                          ) : (
                          <button
                            type="button"
                            onClick={() => setQuitandoAbono(pago.id)}
                            disabled={pendiente || !esAdmin}
                            aria-busy={pendiente}
                            className="text-zinc-500 underline decoration-zinc-700 underline-offset-4 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Deshacer
                          </button>
                          )
                          )}
                        </span>
                        {!soloLectura && quitandoAbono === pago.id ? (
                          <div className="basis-full">
                            <ConfirmarConMotivo
                              pregunta="¿Por qué se deshace este abono?"
                              etiquetaConfirmar="Deshacer abono"
                              pendiente={pendiente}
                              onConfirmar={(motivo) =>
                                quitarAbono(deuda.id, pago.id, motivo)
                              }
                              onCancelar={() => setQuitandoAbono(null)}
                            />
                          </div>
                        ) : null}
                      </li>
                    ))}

                    {!deuda.payments.length ? (
                      <li className="text-[12px] text-zinc-600">
                        Sin abonos todavía.
                      </li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </div>
          );
        })}

        {!deudas.length ? (
          <p className="py-6 text-center text-[13px] text-zinc-500">
            No tiene deudas registradas.
          </p>
        ) : null}
      </div>
    </Panel>
  );
}
