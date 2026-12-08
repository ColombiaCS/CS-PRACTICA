"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  codigoServicio,
  Empty,
  ENLACE_ESTIRADO,
  ErpTable,
  FILA_CLICABLE,
  KpiCard,
  KpiGrid,
  Panel,
  StatusBadge,
  Td,
  Th,
  type BadgeTone,
} from "@/components/erp/primitives";
import { marcarTransferencia } from "@/lib/actions/transferencias";
import { formatCurrency } from "@/lib/calculations";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";
import {
  cantidadDe,
  ESTADOS_DEL_CONTROL,
  etiquetaDeEstado,
  etiquetaDeIndicador,
  type ControlDeTransferencias as Control,
  type EstadoMarcable,
  type TransferenciaMarcada,
} from "@/lib/transferencias";

const TONO: Record<string, BadgeTone> = {
  CONFIRMADO: "green",
  APROBADO: "green",
  PAGO_REGISTRADO: "green",
  PENDIENTE_REVISION: "amber",
  DUPLICADO: "red",
  DUPLICADO_DETECTADO: "amber",
  DUPLICADO_POR_REVISAR: "amber",
  REBOTADO: "red",
  RECHAZADO: "red",
  CUENTA_NO_AUTORIZADA: "red",
};

function fechaHora(iso: string) {
  try {
    return new Intl.DateTimeFormat(APP_LOCALE, {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const botonMarca =
  "rounded-lg border border-zinc-800 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.05em] text-zinc-300 transition-colors hover:border-[#C5A55A]/60 hover:text-[#C5A55A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A] disabled:opacity-50";

/**
 * Control de transferencias del admin: cuantas hay por estado, cuales estan
 * marcadas o por revisar, y el historial de cambios. Sirve para saber en que
 * paso no cuadro el dinero.
 */
export default function ControlDeTransferencias({ control }: { control: Control }) {
  const [pendiente, startTransition] = useTransition();
  const [enCurso, setEnCurso] = useState<string | null>(null);

  function marcar(fila: TransferenciaMarcada, estado: EstadoMarcable) {
    const nota = window.prompt(
      `Nota para marcar como ${etiquetaDeEstado(estado).toLowerCase()} (opcional):`,
      "",
    );
    if (nota === null) return;
    setEnCurso(fila.id);
    startTransition(async () => {
      const resultado = await marcarTransferencia(fila.id, estado, nota);
      setEnCurso(null);
      if (resultado.ok) toast.success("Transferencia marcada.");
      else toast.error(resultado.error);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <KpiGrid columns={6}>
        {ESTADOS_DEL_CONTROL.map((estado) => {
          const fila = control.porEstado.find((f) => f.estado === estado);
          return (
            <KpiCard
              key={estado}
              label={etiquetaDeIndicador(estado)}
              value={cantidadDe(control.porEstado, estado)}
              footnote={formatCurrency(fila?.monto ?? 0)}
            />
          );
        })}
      </KpiGrid>

      <Panel
        title="Transferencias por atender"
        subtitle="Por revisar, duplicadas, rebotadas, rechazadas y de cuenta no autorizada"
        flush
      >
        {control.marcados.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            No hay transferencias marcadas ni por revisar.
          </p>
        ) : (
          <ErpTable>
            <thead>
              <tr>
                <Th>Servicio</Th>
                <Th>Cliente</Th>
                <Th>Estado</Th>
                <Th numeric>Monto</Th>
                <Th numeric>Esperado</Th>
                <Th>Actualizada</Th>
                <Th>Marcar</Th>
              </tr>
            </thead>
            <tbody>
              {control.marcados.map((fila) => (
                <tr key={fila.id} className={fila.servicioId ? FILA_CLICABLE : undefined}>
                  <Td>
                    {fila.servicioId ? (
                      <Link
                        href={`/admin/services/${fila.servicioId}`}
                        className={`font-medium text-[#C5A55A] hover:text-[#E8D5A3] ${ENLACE_ESTIRADO}`}
                      >
                        {codigoServicio(fila.servicioId)}
                      </Link>
                    ) : (
                      <Empty />
                    )}
                  </Td>
                  <Td>{fila.cliente ?? <Empty />}</Td>
                  <Td>
                    <StatusBadge tone={TONO[fila.estado] ?? "zinc"}>
                      {etiquetaDeEstado(fila.estado)}
                    </StatusBadge>
                  </Td>
                  <Td numeric>
                    {fila.monto === null ? <Empty /> : formatCurrency(fila.monto)}
                  </Td>
                  <Td numeric>
                    {fila.montoEsperado === null ? (
                      <Empty />
                    ) : (
                      formatCurrency(fila.montoEsperado)
                    )}
                  </Td>
                  <Td>{fechaHora(fila.actualizadoAt)}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-2">
                      {(["DUPLICADO", "REBOTADO", "RECHAZADO"] as const)
                        .filter((estado) => estado !== fila.estado)
                        .map((estado) => (
                          <button
                            key={estado}
                            type="button"
                            disabled={pendiente && enCurso === fila.id}
                            onClick={() => marcar(fila, estado)}
                            className={`${botonMarca} relative z-10`}
                          >
                            {etiquetaDeEstado(estado).replace(/s$/, "")}
                          </button>
                        ))}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </ErpTable>
        )}
      </Panel>

      <Panel
        title="Historial de cambios"
        subtitle="Quien marco cada transferencia, de que estado a cual y por que"
        flush
      >
        {control.eventos.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            Todavia no se ha marcado ninguna transferencia.
          </p>
        ) : (
          <ErpTable>
            <thead>
              <tr>
                <Th>Fecha</Th>
                <Th>Servicio</Th>
                <Th>Cambio</Th>
                <Th>Nota</Th>
                <Th>Quien</Th>
              </tr>
            </thead>
            <tbody>
              {control.eventos.map((evento) => (
                <tr key={evento.id} className={evento.servicioId ? FILA_CLICABLE : undefined}>
                  <Td>{fechaHora(evento.creadoAt)}</Td>
                  <Td>
                    {evento.servicioId ? (
                      <Link
                        href={`/admin/services/${evento.servicioId}`}
                        className={`font-medium text-[#C5A55A] hover:text-[#E8D5A3] ${ENLACE_ESTIRADO}`}
                      >
                        {codigoServicio(evento.servicioId)}
                      </Link>
                    ) : (
                      <Empty />
                    )}
                  </Td>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2">
                      {evento.estadoAnterior ? (
                        <>
                          <StatusBadge tone={TONO[evento.estadoAnterior] ?? "zinc"}>
                            {etiquetaDeEstado(evento.estadoAnterior)}
                          </StatusBadge>
                          <span aria-hidden="true" className="text-zinc-600">
                            &rarr;
                          </span>
                        </>
                      ) : null}
                      <StatusBadge tone={TONO[evento.estadoNuevo] ?? "zinc"}>
                        {etiquetaDeEstado(evento.estadoNuevo)}
                      </StatusBadge>
                    </span>
                  </Td>
                  <Td className="max-w-[320px] truncate">
                    {evento.nota ?? <Empty />}
                  </Td>
                  <Td>{evento.usuario ?? <Empty />}</Td>
                </tr>
              ))}
            </tbody>
          </ErpTable>
        )}
      </Panel>
    </div>
  );
}
