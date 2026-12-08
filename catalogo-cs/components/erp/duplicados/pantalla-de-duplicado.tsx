"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { fechaHora } from "@/components/erp/duplicados/lista-de-duplicados";
import { Panel, StatusBadge, codigoServicio } from "@/components/erp/primitives";
import { bloquearClienteAction } from "@/lib/actions/clientes";
import { resolverDuplicado } from "@/lib/actions/duplicados";
import { formatCurrency } from "@/lib/calculations";
import {
  ETIQUETA_DE_DUPLICADO,
  rutaDelDuplicado,
  type BaseDelPanel,
  type ComprobanteDelDuplicado,
  type DetalleDeDuplicado,
} from "@/lib/duplicados";

const BOTON =
  "rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A] disabled:opacity-40";

function Comprobante({
  titulo,
  comprobante,
}: {
  titulo: string;
  comprobante: ComprobanteDelDuplicado | null;
}) {
  return (
    <Panel title={titulo}>
      {comprobante === null ? (
        <p className="text-sm text-zinc-500">El comprobante ya no existe.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {comprobante.url ? (
            <a
              href={comprobante.url}
              target="_blank"
              rel="noopener noreferrer"
              className="relative block aspect-3/4 overflow-hidden rounded-xl border border-zinc-800 bg-black"
              title="Abrir el comprobante original"
            >
              <Image
                src={comprobante.url}
                alt={`${titulo} del ${fechaHora(comprobante.creadoAt)}`}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-contain"
              />
            </a>
          ) : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-zinc-500">Recibido</dt>
            <dd className="text-right text-white">{fechaHora(comprobante.creadoAt)}</dd>
            <dt className="text-zinc-500">Monto</dt>
            <dd className="text-right text-white tabular-nums">
              {comprobante.monto == null ? "Sin monto" : formatCurrency(comprobante.monto)}
            </dd>
            <dt className="text-zinc-500">Banco origen</dt>
            <dd className="text-right text-white">{comprobante.bancoOrigen ?? "Sin dato"}</dd>
            <dt className="text-zinc-500">Clave de rastreo</dt>
            <dd className="break-all text-right text-white">
              {comprobante.claveRastreo ?? "Sin dato"}
            </dd>
            <dt className="text-zinc-500">Estado</dt>
            <dd className="text-right text-white">
              {comprobante.estado ?? "Sin estado"}
              {comprobante.confirmado ? " · pago confirmado" : ""}
            </dd>
          </dl>
        </div>
      )}
    </Panel>
  );
}

/**
 * Pantalla de accion de un comprobante duplicado: ambos comprobantes lado a
 * lado, la decision sobre el pago y las acciones sobre el cliente.
 *
 * Aprobar no confirma el dinero: libera el comprobante al flujo normal.
 * Bloquear usa el mecanismo de bloqueo de clientes que ya existe; la sancion
 * queda en la ficha del cliente como bloqueo con su motivo.
 */
export default function PantallaDeDuplicado({
  base,
  detalle,
}: {
  base: BaseDelPanel;
  detalle: DetalleDeDuplicado;
}) {
  const router = useRouter();
  const idNota = useId();
  const idMotivo = useId();
  const [nota, setNota] = useState("");
  const [motivo, setMotivo] = useState("");
  const [hasta, setHasta] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enCurso, iniciar] = useTransition();
  const pendiente = detalle.estado === "pendiente";

  function resolver(decision: "aprobar" | "descartar") {
    setError(null);
    iniciar(async () => {
      const resultado = await resolverDuplicado(detalle.id, decision, nota);
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      toast.success(
        decision === "aprobar" ? "Duplicado aprobado como válido." : "Duplicado descartado.",
      );
      router.push(rutaDelDuplicado(base));
      router.refresh();
    });
  }

  function bloquear() {
    if (!detalle.clienteId) return;
    const clienteId = detalle.clienteId;
    setError(null);
    iniciar(async () => {
      const resultado = await bloquearClienteAction(
        clienteId,
        motivo.trim(),
        hasta ? new Date(`${hasta}T23:59:59`).toISOString() : undefined,
      );
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      toast.success(hasta ? "Cliente suspendido." : "Cliente bloqueado.");
      setMotivo("");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={rutaDelDuplicado(base)}
        className="text-xs font-bold uppercase tracking-[0.14em] text-zinc-500 transition-colors hover:text-[#C5A55A]"
      >
        Volver a duplicados
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-zinc-800 bg-black/40 p-5">
        <div>
          <h1 className="font-heading text-2xl font-semibold text-[#E8D5A3]">
            {detalle.cliente ?? "Cliente sin nombre"}
          </h1>
          <p className="mt-1.5 text-xs text-zinc-500">
            {fechaHora(detalle.creadoAt)}
            {detalle.servicioId ? ` · ${codigoServicio(detalle.servicioId)}` : ""} ·{" "}
            {detalle.duplicadosDelCliente}{" "}
            {detalle.duplicadosDelCliente === 1 ? "duplicado" : "duplicados"} de este cliente
          </p>
        </div>
        <StatusBadge tone={pendiente ? "amber" : detalle.estado === "aprobado" ? "green" : "red"}>
          {ETIQUETA_DE_DUPLICADO[detalle.estado]}
        </StatusBadge>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Comprobante titulo="Comprobante retenido" comprobante={detalle.comprobante} />
        <Comprobante titulo="Comprobante anterior" comprobante={detalle.original} />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Decisión sobre el pago">
          {pendiente ? (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-zinc-500">
                Mientras no decidas, este comprobante no mueve saldo ni pago. Aprobarlo no
                confirma el dinero: sigue el CEP de siempre.
              </p>
              <label htmlFor={idNota} className="text-xs text-zinc-400">
                Nota (opcional)
              </label>
              <textarea
                id={idNota}
                value={nota}
                onChange={(evento) => setNota(evento.target.value)}
                rows={2}
                maxLength={300}
                className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-white focus:border-[#C5A55A] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={enCurso}
                  onClick={() => resolver("aprobar")}
                  className={`${BOTON} bg-[#C5A55A] text-black hover:bg-[#D4AF37]`}
                >
                  Aprobar como válido
                </button>
                <button
                  type="button"
                  disabled={enCurso}
                  onClick={() => resolver("descartar")}
                  className={`${BOTON} border border-zinc-700 text-zinc-300 hover:text-white`}
                >
                  Descartar
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-300">
              {ETIQUETA_DE_DUPLICADO[detalle.estado]}
              {detalle.resueltoPor ? ` por ${detalle.resueltoPor}` : ""}
              {detalle.resueltoAt ? ` el ${fechaHora(detalle.resueltoAt)}` : ""}.
              {detalle.notaResolucion ? ` Nota: ${detalle.notaResolucion}` : ""}
            </p>
          )}
        </Panel>

        <Panel title="Acciones sobre el cliente">
          {!detalle.clienteId ? (
            <p className="text-sm text-zinc-500">El comprobante no tiene un cliente asociado.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {detalle.bloqueoDelCliente.bloqueado ? (
                <p className="text-sm text-red-300">
                  Ya está bloqueado
                  {detalle.bloqueoDelCliente.motivo ? `: ${detalle.bloqueoDelCliente.motivo}` : ""}.
                </p>
              ) : (
                <>
                  <label htmlFor={idMotivo} className="text-xs text-zinc-400">
                    Motivo del bloqueo o la suspensión
                  </label>
                  <textarea
                    id={idMotivo}
                    value={motivo}
                    onChange={(evento) => setMotivo(evento.target.value)}
                    rows={2}
                    placeholder="Comprobante duplicado"
                    className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
                  />
                  <label className="flex flex-col gap-1 text-xs text-zinc-400">
                    Suspender hasta (vacío: bloqueo definitivo)
                    <input
                      type="date"
                      value={hasta}
                      onChange={(evento) => setHasta(evento.target.value)}
                      className="rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-white focus:border-[#C5A55A] focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={enCurso || motivo.trim().length < 3}
                    onClick={bloquear}
                    className={`${BOTON} bg-red-950 text-red-300 hover:bg-red-900`}
                  >
                    {hasta ? "Suspender cliente" : "Bloquear cliente"}
                  </button>
                </>
              )}
              <Link
                href={`/admin/clientes/${detalle.clienteId}`}
                className="text-xs font-bold uppercase tracking-[0.14em] text-[#C5A55A] hover:underline"
              >
                Ver ficha del cliente
              </Link>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
