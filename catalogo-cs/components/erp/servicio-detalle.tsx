import NotaTruncada from "@/components/ui/NotaTruncada";
import Link from "next/link";
import type { ReactNode } from "react";
import { CheckCircle2, Clock, CreditCard, Star, Wallet } from "lucide-react";

import {
  codigoServicio,
  ErpPageHeader,
  CONTROL_INTERNO,
  ErpTable,
  FILA_CLICABLE,
  KpiCard,
  KpiGrid,
  Panel,
  PersonCell,
  RecordLink,
  StatusBadge,
  Td,
  TFootRow,
  Th,
  type BadgeTone,
} from "@/components/erp/primitives";
import AccionesDelServicio from "@/components/erp/acciones-del-servicio";
import AvisoDeCercania from "@/components/erp/aviso-de-cercania";
import CorregirEstadoViaje from "@/components/erp/corregir-estado-viaje";
import CorregirServicio from "@/components/erp/corregir-servicio";
import AnularPagoGrupal from "@/components/erp/anular-pago-grupal";
import BusquedaDeChoferAdmin from "@/components/erp/busqueda-de-chofer-admin";
import ReasignarChofer, {
  type ChoferDisponible,
} from "@/components/erp/reasignar-chofer";
import { type ModeloDisponible } from "@/components/services/reasignar-modelo";
import ComprobantesTransferencia from "@/components/erp/comprobantes-transferencia";
import Pestanas, { type Pestana } from "@/components/erp/ficha/pestanas";
import Senales from "@/components/erp/ficha/senales";
import LineaDeTiempo from "@/components/erp/ficha/linea-de-tiempo";
import {
  ATRIBUCION,
  ESTADO_SERVICIO,
  ESTADO_VIAJE,
  METODO_PAGO,
} from "@/components/erp/ficha/formato";
import { senalesDelServicio } from "@/components/erp/expediente-servicio/senales";
import {
  PersonasDelServicio,
  TiemposDelServicio,
} from "@/components/erp/expediente-servicio/personas";
import { ConductaDelServicio } from "@/components/erp/expediente-servicio/conducta";
import { formatCurrency } from "@/lib/calculations";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";
import type { Service, ServiceRecord, Trip } from "@/lib/types";
import { cancellationReasonLabel } from "@/lib/cancellation-reasons";

/**
 * Ficha completa de un servicio, en pestanas.
 *
 * Arriba lo que hay que saber de un vistazo (estado, quien con quien, senales);
 * debajo una seccion a la vez: resumen, transporte, dinero, conducta y todo lo
 * que paso. El expediente (personas con nombre, tiempos, conducta y linea de
 * tiempo) solo llega al admin; sin el, la ficha muestra lo de siempre.
 */

const TRIP_TONE: Record<Trip["estado"], BadgeTone> = {
  notificado: "zinc",
  aceptado: "gold",
  en_camino: "blue",
  llegado: "blue",
  en_curso: "green",
  finalizado: "green",
  rechazado: "red",
  cancelado: "red",
};

/** Estados de pago y de validacion de comprobante comparten vocabulario. */
const PAGO: Record<string, { label: string; tone: BadgeTone }> = {
  aprobado: { label: "Aprobado", tone: "green" },
  approved: { label: "Aprobado", tone: "green" },
  pendiente: { label: "Pendiente", tone: "amber" },
  pending: { label: "Pendiente", tone: "amber" },
  rechazado: { label: "Rechazado", tone: "red" },
  rejected: { label: "Rechazado", tone: "red" },
};

const num = (value: unknown) => Number(value ?? 0) || 0;

function fechaHora(iso: string | null | undefined) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat(APP_LOCALE, {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return null;
  }
}

export default function ServicioDetalle({
  service,
  expediente = null,
  modelos = [],
  choferes = [],
  puedeCorregir = false,
}: {
  service: Service;
  /** Solo para el admin. La ficha funciona sin el. */
  expediente?: ServiceRecord | null;
  /** Modelos a las que se puede reasignar. La ficha funciona sin ellas. */
  modelos?: ModeloDisponible[];
  /** Choferes a los que se puede pasar un viaje. Igual: opcional. */
  choferes?: ChoferDisponible[];
  /** Solo el admin: abre la pestana Corregir y los controles de cada viaje y pago. */
  puedeCorregir?: boolean;
}) {
  const viajes = service.viajes ?? [];
  const pagos = service.pagos ?? [];
  const participantes = service.participantes ?? [];
  const comprobantes = service.receiptValidations ?? [];
  /*
   * Solo los que tienen imagen: un comprobante sin captura --los que la IA
   * descarto por no serlo-- dejaria un hueco roto en la galeria.
   */
  const comprobantesConFoto = comprobantes
    .filter((comprobante) => Boolean(comprobante.imageUrl))
    .map((comprobante) => ({
      id: comprobante.id,
      url: comprobante.imageUrl as string,
      estado: comprobante.estado,
      monto: comprobante.monto,
      createdAt: comprobante.createdAt,
      clienteNombre: comprobante.clienteNombre,
      observaciones: comprobante.observaciones,
    }));

  const totalFinal = num(service.totalFinal);
  const pagado = num(service.totalPaid);
  const saldo = num(service.pendingBalance);

  /*
   * En un servicio cancelado el cargo original de transporte ya no aplica:
   * mostrarlo contra un costo de cero pintaba un margen que nunca existio. Solo
   * cuenta lo que la oficina decidio cobrarle al cliente viaje por viaje.
   */
  const transporteCobrado =
    service.estado === "cancelado"
      ? viajes.reduce(
          (sum, trip) => (trip.costoCobradoAlCliente ? sum + num(trip.tarifa) : sum),
          0,
        )
      : service.customerTransportCharge != null
        ? num(service.customerTransportCharge)
        : num(service.transportFeeSnapshot);
  const costoTransporte = viajes.reduce(
    (sum, trip) =>
      sum +
      (trip.proveedorTransporte === "uber"
        ? num(trip.tarifa)
        : num(trip.driverPayout)),
    0,
  );

  /* Una duracion final en cero es un cierre forzado, no un servicio de cero horas. */
  const tieneDuracionFinal = num(service.duracionFinalHoras) > 0;
  const duracion = tieneDuracionFinal ? service.duracionFinalHoras : service.duracionPactadaHoras;
  const estado = ESTADO_SERVICIO[service.estado] ?? {
    label: String(service.estado).replaceAll("_", " "),
    tone: "zinc" as BadgeTone,
  };
  const delExpediente = new Map(expediente?.viajes.map((viaje) => [viaje.id, viaje]) ?? []);
  const nombreDe = new Map(
    expediente?.participantes.map((p) => [p.empleadaId, p.nombre]) ?? [],
  );

  /* ---------------------------------------------------------------- */

  const cancelacion =
    service.estado === "cancelado" ? (
      <Panel title="Cancelación">
        <div className="flex flex-col">
          <Row label="Motivo" value={cancellationReasonLabel(service.motivoCancelacion)} />
          {expediente?.cancelacion ? (
            <Row
              label="A quién se atribuye"
              value={ATRIBUCION[expediente.cancelacion.atribuidaA]?.label ?? "Sin atribuir"}
            />
          ) : null}
          <Row label="Cancelado el" value={fechaHora(service.canceladoAt) ?? "Sin registrar"} />
          <Row
            label="Quién"
            value={
              expediente?.personas.canceladoPor ??
              (service.canceladoPorUserId
                ? "Cancelación manual desde la oficina"
                : "Cancelación automática del sistema")
            }
          />
          {service.notaCancelacion ? (
            <Row label="Detalle" value={service.notaCancelacion} />
          ) : null}
        </div>
      </Panel>
    ) : null;

  const kpis = (
    <KpiGrid columns={4}>
      <KpiCard
        label="Total final"
        icon={CreditCard}
        value={formatCurrency(totalFinal)}
        footnote={`Pago: ${METODO_PAGO[service.metodoPago] ?? service.metodoPago}`}
      />
      <KpiCard
        label="Pagado"
        icon={CheckCircle2}
        value={formatCurrency(pagado)}
        footnote={`${pagos.length} ${pagos.length === 1 ? "pago registrado" : "pagos registrados"}`}
      />
      <KpiCard
        label="Saldo pendiente"
        icon={Wallet}
        value={formatCurrency(saldo)}
        footnote={saldo > 0 ? "Servicio sin saldar" : "Servicio saldado"}
      />
      <KpiCard
        label="Duración"
        icon={Clock}
        value={`${num(duracion).toLocaleString(APP_LOCALE)} h`}
        footnote={
          tieneDuracionFinal
            ? `Pactado ${num(service.duracionPactadaHoras)} h`
            : "Aún sin duración final"
        }
      />
    </KpiGrid>
  );

  /* Sin expediente (un jefe): las personas como estaban, sin nombre del jefe. */
  const personas = expediente ? (
    <PersonasDelServicio expediente={expediente} />
  ) : (
    <Panel title="Personas">
      <div className="flex flex-col gap-4">
        <PersonCell
          name={service.empleada?.nombreArtistico ?? service.empleadaId.slice(-6).toUpperCase()}
          meta="Modelo"
          href={`/admin/modelos/${service.empleadaId}`}
          enmarcada
        />
        <PersonCell
          name={service.cliente?.nombre ?? "Cliente"}
          meta={`Cliente ${service.clienteId?.slice(-6).toUpperCase() ?? "MANUAL"}`}
        />
      </div>
    </Panel>
  );

  const calificacion = (
    <Panel title="Calificación del cliente">
      {service.calificacion == null ? (
        <p className="py-4 text-center text-sm text-zinc-500">
          El cliente todavía no calificó este servicio.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-[#C5A55A]" />
            <span className="font-heading text-[26px] font-semibold leading-none text-white tabular-nums">
              {num(service.calificacion).toLocaleString(APP_LOCALE)}
            </span>
            <span className="text-[11px] text-zinc-500">sobre 5</span>
          </div>
          {service.comentariosCalificacion ? (
            <p className="text-[13px] leading-relaxed text-zinc-400">
              {service.comentariosCalificacion}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );

  const notas =
    service.notas || service.notasJefe || service.habitacion ? (
      <Panel title="Notas y ubicación">
        <div className="flex flex-col gap-3">
          {service.habitacion ? (
            <Nota titulo="Habitación o referencia">
              <p className="text-[13px] leading-relaxed text-zinc-400">{service.habitacion}</p>
            </Nota>
          ) : null}
          {service.notas ? (
            <Nota titulo="Del cliente">
              <NotaTruncada
                texto={service.notas}
                className="text-[13px] leading-relaxed text-zinc-400"
              />
            </Nota>
          ) : null}
          {service.notasJefe ? (
            <Nota titulo="Del jefe">
              <NotaTruncada
                texto={service.notasJefe}
                className="text-[13px] leading-relaxed text-zinc-400"
              />
            </Nota>
          ) : null}
        </div>
      </Panel>
    ) : null;

  const tablaDeParticipantes =
    participantes.length > 0 ? (
      <Panel title="Participantes" subtitle="Servicio grupal" flush>
        <ErpTable>
          <thead>
            <tr>
              <Th>Modelo</Th>
              <Th>Rol</Th>
              <Th>Estado</Th>
              <Th numeric>Horas</Th>
              <Th numeric>Subtotal</Th>
            </tr>
          </thead>
          <tbody>
            {participantes.map((participante) => (
              <tr key={participante.id} className={FILA_CLICABLE}>
                <Td>
                  <RecordLink href={`/admin/modelos/${participante.employeeId}`} stretched>
                    {nombreDe.get(participante.employeeId) ??
                      participante.employeeId.slice(-6).toUpperCase()}
                  </RecordLink>
                </Td>
                <Td className="capitalize">{participante.role}</Td>
                <Td>
                  <StatusBadge tone={participante.status === "activa" ? "green" : "zinc"}>
                    {participante.status.replaceAll("_", " ")}
                  </StatusBadge>
                </Td>
                <Td numeric>{num(participante.billableHours)}</Td>
                <Td numeric>{formatCurrency(participante.confirmedSubtotal)}</Td>
              </tr>
            ))}
          </tbody>
        </ErpTable>
      </Panel>
    ) : null;

  const resumen = (
    <>
      {cancelacion}
      {kpis}
      <DosColumnas
        izquierda={
          <>
            {personas}
            {tablaDeParticipantes}
          </>
        }
        derecha={
          <>
            {expediente ? <TiemposDelServicio expediente={expediente} /> : null}
            {calificacion}
            {notas}
          </>
        }
      />
    </>
  );

  const transporte = (
    <Panel
      title="Viajes"
      subtitle="Ida y regreso"
      flush
      action={
        <StatusBadge tone={service.estadoLiquidacion === "cerrada" ? "green" : "amber"}>
          {service.estadoLiquidacion === "cerrada" ? "Transporte cerrado" : "Transporte pendiente"}
        </StatusBadge>
      }
    >
      {viajes.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-zinc-500">
          Este servicio no tiene viajes registrados.
        </p>
      ) : (
        <ErpTable>
          <thead>
            <tr>
              <Th>Tramo</Th>
              <Th>Quién lo hizo</Th>
              <Th numeric>Tarifa</Th>
              <Th numeric>Costo empresa</Th>
              <Th>Estado</Th>
            </tr>
          </thead>
          <tbody>
            {viajes.map((trip) => {
              const costo =
                trip.proveedorTransporte === "uber" ? num(trip.tarifa) : num(trip.driverPayout);
              const detalle = delExpediente.get(trip.id);
              return (
                <tr key={trip.id} className={detalle?.chofer ? FILA_CLICABLE : undefined}>
                  <Td>
                    <span className="font-semibold capitalize text-white">{trip.tipo}</span>
                    {detalle?.pasajeras.length ? (
                      <span className="block text-[11px] text-zinc-500">
                        {detalle.pasajeras.join(", ")}
                      </span>
                    ) : null}
                  </Td>
                  <Td>
                    <QuienLoHizo trip={trip} detalle={detalle} />
                  </Td>
                  <Td numeric>{formatCurrency(trip.tarifa)}</Td>
                  <Td numeric>{formatCurrency(costo)}</Td>
                  <Td>
                    {trip.canceladoConCosto && !trip.fareConfirmedAt ? (
                      <StatusBadge tone="red">Costo por cerrar</StatusBadge>
                    ) : trip.canceladoConCosto ? (
                      <StatusBadge tone={trip.costoCobradoAlCliente ? "gold" : "zinc"}>
                        {trip.costoCobradoAlCliente ? "Cobrado al cliente" : "Lo asume la casa"}
                      </StatusBadge>
                    ) : (
                      <div className="flex flex-col items-start gap-1.5">
                        <StatusBadge tone={TRIP_TONE[trip.estado] ?? "zinc"}>
                          {trip.repartoDetenidoAt && trip.estado === "notificado"
                            ? "búsqueda detenida"
                            : (ESTADO_VIAJE[trip.estado] ?? trip.estado.replaceAll("_", " "))}
                        </StatusBadge>
                        {trip.proveedorTransporte === "uber" ? (
                          trip.uberScreenshotUrl ? (
                            <span className="text-[11px] text-zinc-500">Captura adjunta</span>
                          ) : (
                            <span className="text-[11px] text-red-300">Sin captura</span>
                          )
                        ) : null}
                        {/*
                          Los estados de un viaje solo avanzan y solo los
                          mueve el chofer: sin esto, un toque equivocado no
                          tenia arreglo por ningun sitio.
                        */}
                        <div className={`${CONTROL_INTERNO} flex flex-col items-start gap-1.5`}>
                          {puedeCorregir ? (
                            <CorregirEstadoViaje
                              tripId={trip.id}
                              estadoActual={trip.estado}
                              proveedor={trip.proveedorTransporte}
                              driverPayout={num(trip.driverPayout)}
                              horaFinViaje={trip.horaFinViaje}
                              enCortePagado={Boolean(trip.driverSettlementId)}
                            />
                          ) : null}
                          {/* Solo mientras se busca: con chofer aceptado ya no aplica. */}
                          {trip.estado === "notificado" &&
                          trip.proveedorTransporte === "interno" ? (
                            <BusquedaDeChoferAdmin
                              tripId={trip.id}
                              viaje={trip}
                            />
                          ) : null}
                          <ReasignarChofer
                            tripId={trip.id}
                            estadoActual={trip.estado}
                            choferActualId={trip.choferId}
                            choferes={choferes}
                          />
                        </div>
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <TFootRow>
              <Td>Total</Td>
              <Td />
              <Td numeric>{formatCurrency(transporteCobrado)}</Td>
              <Td numeric>{formatCurrency(costoTransporte)}</Td>
              <Td />
            </TFootRow>
          </tfoot>
        </ErpTable>
      )}
    </Panel>
  );

  const extrasYExtensiones =
    expediente && (expediente.extras.length > 0 || expediente.extensiones.length > 0) ? (
      <Panel title="Extras y extensiones">
        <ul className="flex flex-col divide-y divide-zinc-800/60">
          {expediente.extensiones.map((x, i) => (
            <Linea
              key={`x-${i}`}
              titulo={`${x.horas} h más`}
              meta={`${fechaHora(x.at) ?? ""}${x.aceptadaPor ? ` · la aceptó ${x.aceptadaPor}` : ""}`}
              monto={x.monto}
            />
          ))}
          {expediente.extras.map((x, i) => (
            <Linea
              key={`e-${i}`}
              titulo={x.nombre}
              meta={[
                fechaHora(x.at),
                x.metodoPago ? (METODO_PAGO[x.metodoPago] ?? x.metodoPago) : null,
                x.modelo,
              ]
                .filter(Boolean)
                .join(" · ")}
              monto={x.precio}
            />
          ))}
        </ul>
      </Panel>
    ) : null;

  const dinero = (
    <DosColumnas
      izquierda={
        <>
          <Panel title="Cómo se compone el cobro">
            <div className="flex flex-col">
              <Row label="Tarifa por hora pactada" value={formatCurrency(service.precioBaseHoraPactado)} />
              <Row label="Total base" value={formatCurrency(service.totalBase)} />
              <Row label="Total de extras" value={formatCurrency(service.totalExtras)} />
              <Row label="Transporte cobrado al cliente" value={formatCurrency(transporteCobrado)} />
              <AvisoDeCercania servicio={service} className="px-5 py-3" />
              {num(service.manualTransportAdjustment) !== 0 ? (
                <Row
                  label="Ajuste manual de transporte"
                  value={formatCurrency(service.manualTransportAdjustment)}
                />
              ) : null}
              <Row label="Total final" value={formatCurrency(totalFinal)} emphasis />
            </div>
          </Panel>
          {extrasYExtensiones}
        </>
      }
      derecha={
        <>
          <Panel title="Pagos y comprobantes" flush>
            {pagos.length === 0 && comprobantes.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-zinc-500">
                Todavía no hay pagos registrados.
              </p>
            ) : (
              <ul className="flex flex-col">
                {pagos.map((pago) => (
                  <FilaDePago
                    key={pago.id}
                    titulo={formatCurrency(pago.amount)}
                    meta={`${fechaHora(pago.createdAt) ?? "Sin fecha"}${pago.notes ? ` · ${pago.notes}` : ""}`}
                    estado={pago.status}
                    accion={
                      puedeCorregir &&
                      service.serviceType === "grupal" &&
                      pago.status === "aprobado" ? (
                        <AnularPagoGrupal servicioId={service.id} pagoId={pago.id} />
                      ) : null
                    }
                  />
                ))}
                {comprobantes.map((comprobante) => (
                  <FilaDePago
                    key={comprobante.id}
                    titulo="Comprobante"
                    meta={fechaHora(comprobante.createdAt) ?? "Sin fecha"}
                    estado={comprobante.estado ?? "pendiente"}
                  />
                ))}
              </ul>
            )}
          </Panel>
          {/*
            Las capturas, aparte de la lista de arriba: la fila dice que hay un
            comprobante y en que estado quedo, pero quien revisa un cobro
            necesita ver la transferencia.
          */}
          {comprobantesConFoto.length > 0 ? (
            <ComprobantesTransferencia
              comprobantes={comprobantesConFoto}
              subtitle="Capturas recibidas para este servicio"
            />
          ) : null}
        </>
      }
    />
  );

  /* Sin expediente, la linea de tiempo son las cinco horas que trae el servicio. */
  const lineaBasica = [
    { label: "Solicitud creada", iso: service.createdAt },
    { label: "Inicio estimado", iso: service.horaInicioEstimada },
    { label: "Servicio iniciado", iso: service.horaInicioServicio },
    { label: "Servicio finalizado", iso: service.horaFinServicio },
    { label: "Llegada a casa", iso: service.horaLlegadaCasa },
  ]
    .filter((evento): evento is { label: string; iso: string } => !!evento.iso)
    .sort((a, b) => new Date(a.iso).getTime() - new Date(b.iso).getTime());

  const historial = expediente ? (
    <LineaDeTiempo eventos={expediente.eventos} recortados={expediente.eventosRecortados} />
  ) : (
    <Panel title="Línea de tiempo" flush>
      {lineaBasica.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-zinc-500">Sin eventos registrados.</p>
      ) : (
        <ul className="flex flex-col">
          {lineaBasica.map((evento) => (
            <li
              key={evento.label}
              className="flex items-center justify-between gap-3 border-b border-zinc-800/55 px-5 py-[13px] last:border-b-0"
            >
              <span className="font-semibold text-white">{evento.label}</span>
              <span className="text-[11px] text-zinc-500">{fechaHora(evento.iso)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  const reportes = expediente?.conducta.reportes.length ?? 0;
  const pestanas: Pestana[] = [
    { id: "resumen", label: "Resumen", contenido: resumen },
    { id: "transporte", label: "Transporte", cuenta: viajes.length, contenido: transporte },
    { id: "dinero", label: "Dinero", alerta: saldo > 0 && service.estado === "finalizado", contenido: dinero },
    ...(expediente
      ? [
          {
            id: "conducta",
            label: "Conducta",
            cuenta:
              expediente.conducta.reportes.length + expediente.conducta.calificaciones.length,
            alerta: reportes > 0,
            contenido: <ConductaDelServicio servicioId={service.id} expediente={expediente} />,
          } satisfies Pestana,
        ]
      : []),
    ...(puedeCorregir
      ? [
          {
            id: "corregir",
            label: "Corregir",
            contenido: (
              <CorregirServicio
                servicio={service}
                extras={(expediente?.extras ?? []).map((extra) => ({
                  id: extra.id,
                  nombre: extra.nombre,
                  precio: extra.precio,
                  metodoPago: extra.metodoPago,
                }))}
                extensiones={(expediente?.extensiones ?? []).map((extension) => ({
                  id: extension.id,
                  horas: extension.horas,
                  monto: extension.monto,
                }))}
              />
            ),
          } satisfies Pestana,
        ]
      : []),
    {
      id: "historial",
      label: "Historial",
      cuenta: expediente ? expediente.eventos.length : undefined,
      contenido: historial,
    },
  ];

  const cliente =
    expediente?.personas.cliente?.nombre ??
    expediente?.personas.clienteLibre ??
    service.cliente?.nombre ??
    null;
  const modelo = expediente?.personas.modelo?.nombre ?? service.empleada?.nombreArtistico;

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title={`Servicio ${codigoServicio(service.id)}`}
        description={[
          service.serviceType === "grupal" ? "Grupal" : "Individual",
          modelo && cliente ? `${modelo} con ${cliente}` : null,
          `creado el ${fechaHora(service.createdAt) ?? "sin fecha"}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <StatusBadge tone={estado.tone} dot={service.estado === "en_curso"}>
              {estado.label}
            </StatusBadge>
            <Link
              href="/admin/services"
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.05em] text-zinc-300 transition-colors hover:text-white"
            >
              Volver
            </Link>
          </>
        }
      />

      {expediente ? <Senales senales={senalesDelServicio(service, expediente)} /> : null}

      {/*
        Las acciones van antes de las pestanas: son lo que se viene a hacer
        cuando el servicio esta vivo, y no deben quedar escondidas en una.
      */}
      <AccionesDelServicio
        servicioId={service.id}
        estado={String(service.estado)}
        empleadaId={service.empleadaId}
        etiqueta={service.empleada?.nombreArtistico ?? "este servicio"}
        modelos={modelos}
      />

      <Pestanas pestanas={pestanas} etiqueta="Secciones del servicio" />
    </div>
  );
}

function DosColumnas({ izquierda, derecha }: { izquierda: ReactNode; derecha: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">{izquierda}</div>
      <div className="flex min-w-0 flex-col gap-6">{derecha}</div>
    </div>
  );
}

/** Quien hizo el viaje y cuanto tardo en tomarlo, si hay expediente. */
function QuienLoHizo({
  trip,
  detalle,
}: {
  trip: Trip;
  detalle: ServiceRecord["viajes"][number] | undefined;
}) {
  if (detalle?.externo) {
    return <span className="text-zinc-300">{detalle.externo}</span>;
  }
  if (!detalle) {
    return <span className="capitalize text-zinc-500">{trip.proveedorTransporte}</span>;
  }
  const notas = [
    detalle.minutosParaAceptar !== null ? `lo tomó en ${detalle.minutosParaAceptar} min` : null,
    detalle.choferesNotificados > 1 ? `se avisó a ${detalle.choferesNotificados}` : null,
    detalle.choferAnterior ? `antes ${detalle.choferAnterior}` : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-0.5">
      {detalle.chofer ? (
        <RecordLink href={`/admin/drivers/${detalle.chofer.id}`} className="w-fit" stretched>
          {detalle.chofer.nombre}
        </RecordLink>
      ) : (
        <span className="text-zinc-500">Sin chofer</span>
      )}
      {notas.length > 0 ? (
        <span className="text-[11px] text-zinc-500">{notas.join(" · ")}</span>
      ) : null}
    </div>
  );
}

function FilaDePago({
  titulo,
  meta,
  estado,
  accion = null,
}: {
  titulo: string;
  meta: string;
  estado: string;
  accion?: ReactNode;
}) {
  const visto = PAGO[estado] ?? { label: estado, tone: "zinc" as BadgeTone };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/55 px-5 py-[13px] last:border-b-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold text-white">{titulo}</span>
        <span className="text-[11px] text-zinc-500">{meta}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={visto.tone}>{visto.label}</StatusBadge>
        {accion}
      </div>
    </li>
  );
}

function Linea({ titulo, meta, monto }: { titulo: string; meta: string; monto: number }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-2.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-semibold text-zinc-200">{titulo}</span>
        <span className="text-[11px] text-zinc-500">{meta}</span>
      </div>
      <span className="text-[13px] font-semibold tabular-nums text-zinc-200">
        {formatCurrency(monto)}
      </span>
    </li>
  );
}

function Nota({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        {titulo}
      </span>
      {children}
    </div>
  );
}

/** Fila etiqueta / valor. */
function Row({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/50 py-[9px] last:border-b-0">
      <span className={emphasis ? "text-xs font-semibold text-zinc-200" : "text-xs text-zinc-500"}>
        {label}
      </span>
      <span
        className={
          emphasis
            ? "text-base font-semibold tabular-nums text-[#E8D5A3]"
            : "text-right text-[13px] font-semibold tabular-nums text-zinc-200"
        }
      >
        {value}
      </span>
    </div>
  );
}
