"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { Panel, StatusBadge, codigoServicio, type BadgeTone } from "@/components/erp/primitives";
import ReceiptVerification, { BANXICO_CEP_URL } from "@/components/services/receipt-verification";
import { formatCurrency } from "@/lib/calculations";
import {
  LECTURA_DE_LA_FOTO,
  PESTANAS_DE_LA_BANDEJA,
  TEXTO_VACIO,
  type ComprobantePorAutorizar,
  type EstadoDeLaBandeja,
} from "@/lib/comprobantes-por-autorizar";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";

const TONO: Record<string, BadgeTone> = {
  APROBADO: "green",
  PENDIENTE_REVISION: "amber",
  RECHAZADO: "red",
  REBOTADO: "red",
  DUPLICADO: "red",
};

function fechaHora(iso: string) {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/**
 * Bandeja de comprobantes de transferencia, el unico lugar donde se autorizan.
 *
 * El recorrido es el mismo para jefe y admin: llega el aviso (toast y contador),
 * se abre esta pantalla, se mira la foto contra lo esperado, se consulta el CEP
 * en Banxico y se autoriza (confirmar el CEP) o se rechaza (marcar la
 * transferencia) con su motivo. Reutiliza `ReceiptVerification`, la misma
 * verificacion del expediente y de las evidencias. Lo que dice la foto es solo
 * una pista: nada se da por pagado sin esa accion humana.
 */
export default function ListaDeComprobantes({
  base,
  estado,
  pendientes,
  items,
}: {
  base: "/admin" | "/jefe";
  estado: EstadoDeLaBandeja;
  /** Siempre el contador de pendientes, no el de la pestaña abierta. */
  pendientes: number;
  items: ComprobantePorAutorizar[];
}) {
  const router = useRouter();

  function alTerminar() {
    toast.success("Listo. Quedó registrado; sigue con el siguiente comprobante pendiente.");
    router.refresh();
  }

  return (
    <Panel
      title="Comprobantes por autorizar"
      subtitle="Las transferencias no se comprueban solas: revisa la foto, consulta el CEP y autoriza o rechaza"
    >
      <nav aria-label="Estado de los comprobantes" className="mb-4 flex flex-wrap gap-2">
        {PESTANAS_DE_LA_BANDEJA.map((pestana) => {
          const activa = pestana.estado === estado;
          return (
            <Link
              key={pestana.estado}
              href={
                pestana.estado === "pendiente"
                  ? `${base}/transferencias`
                  : `${base}/transferencias?estado=${pestana.estado}`
              }
              aria-current={activa ? "page" : undefined}
              className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A] ${
                activa
                  ? "border-[#C5A55A] bg-[#C5A55A] text-black"
                  : "border-zinc-800 text-zinc-400 hover:border-[#C5A55A]/60 hover:text-[#E8D5A3]"
              }`}
            >
              {pestana.etiqueta}
              {pestana.estado === "pendiente" ? ` (${pendientes})` : ""}
            </Link>
          );
        })}
      </nav>

      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">{TEXTO_VACIO[estado]}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((fila) => (
            <li
              key={fila.id}
              className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-black/60 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {fila.cliente ?? "Cliente sin nombre"}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {fechaHora(fila.creadoAt)}
                    {fila.servicioId ? ` · Servicio ${codigoServicio(fila.servicioId)}` : " · Sin servicio vinculado"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fila.esPrueba ? <StatusBadge tone="zinc">Prueba</StatusBadge> : null}
                  {fila.confirmadoAt ? (
                    <StatusBadge tone="green">Autorizado</StatusBadge>
                  ) : (
                    <StatusBadge tone={TONO[fila.estado] ?? "zinc"}>
                      {LECTURA_DE_LA_FOTO[fila.estado] ?? fila.estado}
                    </StatusBadge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                {fila.url ? (
                  <a
                    href={fila.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Abrir la foto del comprobante"
                    className="shrink-0 overflow-hidden rounded-xl border border-zinc-800 hover:border-[#C5A55A]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- evidencia externa (R2), sin optimizador */}
                    <img
                      src={fila.url}
                      alt="Comprobante de transferencia"
                      loading="lazy"
                      className="h-28 w-28 object-cover"
                    />
                  </a>
                ) : null}
                <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Monto esperado</dt>
                    <dd className="text-sm text-zinc-200">
                      {fila.montoEsperado == null ? "Sin monto acordado" : formatCurrency(fila.montoEsperado)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Monto detectado</dt>
                    <dd className="text-sm text-zinc-200">
                      {fila.monto == null ? "No legible" : formatCurrency(fila.monto)}
                    </dd>
                  </div>
                  {fila.observaciones ? (
                    <div className="col-span-2">
                      <dt className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Observación</dt>
                      <dd className="line-clamp-2 text-zinc-400">{fila.observaciones}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              {!fila.servicioId && !fila.confirmadoAt ? (
                <p className="text-xs text-[#E8D5A3]">
                  Aún no hay servicio vinculado: acepta la reserva desde el chat para poder
                  confirmar el CEP.{" "}
                  {fila.conversationId ? (
                    <Link href="/jefe/chats-web" className="underline">
                      Ir a los chats
                    </Link>
                  ) : null}
                </p>
              ) : null}

              {!fila.confirmadoAt ? (
                <>
                  <ol className="list-inside list-decimal text-xs text-zinc-400">
                    <li>Consulta el CEP en Banxico con los datos de la foto.</li>
                    <li>Abre &quot;Revisar datos&quot; y captura lo que dice el CEP.</li>
                    <li>Registra la confirmación para autorizar, o marca la transferencia como rechazada con su motivo.</li>
                  </ol>
                  <a
                    href={BANXICO_CEP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-fit items-center gap-2 rounded-lg border border-[#C5A55A] px-3 py-2 text-xs font-semibold text-[#E8D5A3] hover:bg-[#C5A55A] hover:text-black"
                  >
                    Consultar CEP en Banxico <ExternalLink size={14} />
                  </a>
                </>
              ) : null}

              <ReceiptVerification
                receipt={{
                  id: fila.id,
                  serviceId: fila.servicioId,
                  serviceType: fila.serviceType,
                  status: fila.estado,
                  amount: fila.monto,
                  expectedAmount: fila.montoEsperado,
                  originBank: fila.bancoOrigen,
                  destinationBank: fila.bancoDestino,
                  destinationAccount: fila.cuentaDestino,
                  trackingKey: fila.claveRastreo,
                  reference: fila.referencia,
                  folio: fila.folio,
                  transferDate: fila.fechaTransferencia,
                  paymentConfirmedAt: fila.confirmadoAt,
                  ubicacionPorAprobar: fila.ubicacionPorAprobar,
                }}
                onConfirmed={alTerminar}
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
