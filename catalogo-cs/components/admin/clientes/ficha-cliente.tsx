"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  bloquearClienteAction,
  desbloquearClienteAction,
} from "@/lib/actions/clientes";
import type { ClientDossier } from "@/lib/types";
import { APP_LOCALE } from "@/lib/locale";
import {
  ENLACE_ESTIRADO,
  FILA_CLICABLE,
  StatusBadge,
  codigoServicio,
} from "@/components/erp/primitives";
import Pestanas, { type Pestana } from "@/components/erp/ficha/pestanas";
import Senales, { type Senal } from "@/components/erp/ficha/senales";
import SerieMensual, { ORO } from "@/components/erp/ficha/serie-mensual";
import LineaDeTiempo from "@/components/erp/ficha/linea-de-tiempo";
import { PanelDeCambios } from "@/components/erp/ficha/bitacora";
import { ATRIBUCION, ESTADO_SERVICIO } from "@/components/erp/ficha/formato";
import { ETIQUETA_DE_DUPLICADO } from "@/lib/duplicados";
import TarjetaDeAccesoAdmin from "./tarjeta-de-acceso";

/*
 * La grafica de modelos va en una sola serie dorada: la identidad de cada
 * barra la lleva su etiqueta en el eje, nunca el color.
 */
const REJILLA = "#27272a";
const TINTA_SUAVE = "#71717a";

const moneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0,
});

const fechaCorta = (valor: string | null) =>
  valor
    ? new Date(valor).toLocaleDateString(APP_LOCALE, {
        timeZone: "America/Mexico_City",
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "Nunca";

const METODO: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  mixto: "Mixto",
};

/** El número que responde la pregunta, sin gráfica alrededor. */
function Dato({
  etiqueta,
  valor,
  detalle,
}: {
  etiqueta: string;
  valor: string;
  detalle?: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 px-5 py-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        {etiqueta}
      </p>
      <p className="mt-1.5 font-heading text-2xl font-semibold text-white tabular-nums">
        {valor}
      </p>
      {detalle ? (
        <p className="mt-0.5 text-xs text-zinc-500">{detalle}</p>
      ) : null}
    </div>
  );
}

function Panel({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        {titulo}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Fila etiqueta y valor de las listas cortas de la ficha. */
function Linea({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <li className="flex items-baseline justify-between gap-4 border-b border-zinc-800/50 py-2.5 last:border-b-0">
      <span className="text-sm text-zinc-400">{etiqueta}</span>
      <span className="text-right text-sm tabular-nums text-white">{valor}</span>
    </li>
  );
}

function Etiqueta({
  active,
  payload,
  label,
  formato,
}: {
  active?: boolean;
  payload?: { value: number; payload: Record<string, unknown> }[];
  label?: string;
  formato: (valor: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-zinc-800 bg-black px-3 py-2 shadow-lg">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        {label}
      </p>
      <p className="mt-0.5 text-[13px] font-semibold tabular-nums text-white">
        {formato(payload[0].value)}
      </p>
    </div>
  );
}

/** Lo que pesa al decidir si se le atiende, se le cuida o se le bloquea. */
function senalesDelCliente(ficha: ClientDossier, bloqueado: boolean): Senal[] {
  const lista: Senal[] = [];
  const r = ficha.resumen;
  const desistio = ficha.cancelaciones
    .filter((c) => c.atribuidaA === "cliente")
    .reduce((suma, c) => suma + c.cantidad, 0);
  const alertasAbiertas = ficha.alertas.filter((a) => !a.atendida).length;

  if (bloqueado) lista.push({ texto: "Está bloqueado", tono: "grave" });
  if (ficha.reportesRecibidos.length > 0)
    lista.push({
      texto: `${ficha.reportesRecibidos.length} ${ficha.reportesRecibidos.length === 1 ? "reporte de una modelo" : "reportes de modelos"}`,
      tono: "atencion",
    });
  const duplicadosPendientes = ficha.comprobantesDuplicados.filter(
    (d) => d.estado === "pendiente",
  ).length;
  if (ficha.comprobantesDuplicados.length > 0)
    lista.push({
      texto: `${ficha.comprobantesDuplicados.length} ${ficha.comprobantesDuplicados.length === 1 ? "comprobante duplicado" : "comprobantes duplicados"}${duplicadosPendientes > 0 ? ` (${duplicadosPendientes} por revisar)` : ""}`,
      tono: duplicadosPendientes > 0 ? "grave" : "atencion",
    });
  if (desistio >= 2)
    lista.push({ texto: `Canceló ${desistio} servicios por su cuenta`, tono: "atencion" });
  if (alertasAbiertas > 0)
    lista.push({
      texto: `${alertasAbiertas} ${alertasAbiertas === 1 ? "alerta de sentimiento sin atender" : "alertas de sentimiento sin atender"}`,
      tono: "atencion",
    });
  if (r.calificacionPromedioQueRecibio !== null && r.calificacionPromedioQueRecibio < 3.5)
    lista.push({
      texto: `Las modelos lo califican con ${r.calificacionPromedioQueRecibio.toFixed(1)} de 5`,
      tono: "atencion",
    });
  if (ficha.verificacion.tieneCuenta && !ficha.verificacion.telefonoAt)
    lista.push({ texto: "No ha verificado su teléfono", tono: "atencion" });
  if (r.finalizados >= 3)
    lista.push({ texto: `Cliente recurrente: ${r.finalizados} servicios`, tono: "bueno" });
  if (ficha.referidos.total > 0)
    lista.push({
      texto: `Invitó a ${ficha.referidos.total} ${ficha.referidos.total === 1 ? "amigo" : "amigos"}`,
      tono: "bueno",
    });
  return lista;
}

export default function FichaCliente({
  ficha,
  puedeCambiarAcceso = false,
}: {
  ficha: ClientDossier;
  /** Solo el admin cambia el acceso; el jefe lo ve. */
  puedeCambiarAcceso?: boolean;
}) {
  const [bloqueo, setBloqueo] = useState(ficha.bloqueo);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enCurso, startTransition] = useTransition();

  const nombre = ficha.cliente.nombre || "Cliente sin nombre";

  const aplicarBloqueo = () => {
    setError(null);
    startTransition(async () => {
      const resultado = bloqueo.bloqueado
        ? await desbloquearClienteAction(ficha.cliente.id, motivo)
        : await bloquearClienteAction(ficha.cliente.id, motivo);
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      setBloqueo({
        bloqueado: !bloqueo.bloqueado,
        tipo: bloqueo.bloqueado ? null : "permanent_ban",
        motivo: bloqueo.bloqueado ? null : motivo,
        desde: bloqueo.bloqueado ? null : new Date().toISOString(),
        hasta: null,
      });
      setMotivo("");
    });
  };

  const { resumen } = ficha;
  const dosColumnas = (izquierda: React.ReactNode, derecha: React.ReactNode) => (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">{izquierda}</div>
      <div className="flex min-w-0 flex-col gap-6">{derecha}</div>
    </div>
  );

  /* ------------------------------ Resumen ------------------------------ */
  const resumenContenido = (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Dato
          etiqueta="Gasto total"
          valor={moneda.format(resumen.gastoTotal)}
          detalle={`${resumen.finalizados} servicios finalizados`}
        />
        <Dato
          etiqueta="Ticket promedio"
          valor={moneda.format(resumen.ticketPromedio)}
          detalle={`${resumen.horasTotales} horas en total`}
        />
        <Dato
          etiqueta="Última visita"
          valor={fechaCorta(resumen.ultimoServicioAt)}
          detalle={
            resumen.diasDesdeUltimoServicio === null
              ? "Sin servicios"
              : `Hace ${resumen.diasDesdeUltimoServicio} días`
          }
        />
        <Dato
          etiqueta="Cancelados"
          valor={String(resumen.cancelados)}
          detalle={`de ${resumen.serviciosTotales} solicitados`}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SerieMensual
          titulo="Gasto por mes"
          datos={ficha.porMes}
          barras={[{ clave: "gasto", nombre: "gasto", color: ORO }]}
          esDinero
        />
        <SerieMensual
          titulo="Servicios por mes"
          datos={ficha.porMes}
          barras={[{ clave: "servicios", nombre: "servicios", color: ORO }]}
        />
      </div>
      <Panel titulo="Cómo paga">
        {ficha.porMetodoPago.length === 0 ? (
          <p className="text-sm text-zinc-500">Todavía sin servicios.</p>
        ) : (
          <ul className="flex flex-col">
            {ficha.porMetodoPago.map((fila) => (
              <Linea
                key={fila.metodo}
                etiqueta={METODO[fila.metodo] ?? fila.metodo}
                valor={`${fila.servicios} · ${moneda.format(fila.gasto)}`}
              />
            ))}
          </ul>
        )}
      </Panel>
    </>
  );

  /* ------------------------------ Servicios ---------------------------- */
  const serviciosContenido = dosColumnas(
    <Panel titulo="Últimos servicios">
      {ficha.servicios.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía sin servicios.</p>
      ) : (
        <ul className="flex flex-col">
          {ficha.servicios.map((servicio) => {
            const estado = ESTADO_SERVICIO[servicio.estado] ?? { label: servicio.estado, tone: "zinc" as const };
            return (
              <li
                key={servicio.id}
                className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-zinc-800/50 py-2.5 last:border-b-0 ${FILA_CLICABLE}`}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/services/${servicio.id}`}
                      className={`font-mono text-[12px] text-[#C5A55A] hover:underline ${ENLACE_ESTIRADO}`}
                    >
                      {codigoServicio(servicio.id)}
                    </Link>
                    <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>
                    {servicio.registroManual ? <StatusBadge tone="zinc">A mano</StatusBadge> : null}
                  </div>
                  <span className="text-[12px] text-zinc-500">
                    {fechaCorta(servicio.fecha)} · {servicio.empleada ?? "Sin asignar"}
                  </span>
                </div>
                <span className="tabular-nums text-sm text-white">
                  {moneda.format(servicio.total ?? 0)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>,
    <>
      <Panel titulo="Dónde pide">
        {ficha.lugares.length === 0 ? (
          <p className="text-sm text-zinc-500">Todavía sin servicios.</p>
        ) : (
          <ul className="flex flex-col">
            {ficha.lugares.map((lugar) => (
              <Linea
                key={lugar.lugar}
                etiqueta={lugar.lugar}
                valor={`${lugar.servicios} · último ${fechaCorta(lugar.ultimoAt)}`}
              />
            ))}
          </ul>
        )}
      </Panel>
      <Panel titulo="Por qué se cancelaron">
        {ficha.cancelaciones.length === 0 ? (
          <p className="text-sm text-zinc-500">Ningún servicio suyo se ha cancelado.</p>
        ) : (
          <ul className="flex flex-col">
            {ficha.cancelaciones.map((c) => {
              const atribucion = ATRIBUCION[c.atribuidaA] ?? ATRIBUCION.ninguno;
              return (
                <li
                  key={c.motivo}
                  className="flex items-center justify-between gap-3 border-b border-zinc-800/50 py-2.5 last:border-b-0"
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm text-zinc-300">
                    {c.motivo}
                    <StatusBadge tone={atribucion.tone}>
                      {c.atribuidaA === "cliente" ? "Suya" : atribucion.label}
                    </StatusBadge>
                  </span>
                  <span className="tabular-nums text-sm text-white">{c.cantidad}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>,
  );

  /* ------------------------------ Modelos ------------------------------ */
  const modelosContenido = dosColumnas(
    <Panel titulo="Con qué modelos">
      {ficha.porEmpleada.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía sin servicios.</p>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={ficha.porEmpleada}
              margin={{ top: 4, right: 12, bottom: 0, left: 4 }}
            >
              <CartesianGrid stroke={REJILLA} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: TINTA_SUAVE, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
              <YAxis
                type="category"
                dataKey="nombre"
                tick={{ fill: TINTA_SUAVE, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={90}
              />
              <Tooltip
                cursor={{ fill: "#18181b" }}
                content={<Etiqueta formato={(v) => `${v} servicios`} />}
              />
              <Bar dataKey="servicios" fill={ORO} radius={[0, 4, 4, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>,
    <Panel titulo="Lo que opinan las modelos de él">
      {ficha.opinionesDeModelos.length === 0 ? (
        <p className="text-sm text-zinc-500">Ninguna modelo lo ha calificado.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {ficha.opinionesDeModelos.map((opinion, indice) => (
            <li
              key={`${opinion.createdAt}-${indice}`}
              className="border-b border-zinc-800/50 pb-3 last:border-b-0 last:pb-0"
            >
              <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                {fechaCorta(opinion.createdAt)} · {opinion.empleada ?? "Modelo"} ·{" "}
                {opinion.estrellas} de 5
              </p>
              {opinion.comentario ? (
                <p className="mt-1 text-sm text-zinc-300">{opinion.comentario}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>,
  );

  /* ------------------------------ Conducta ----------------------------- */
  const conductaContenido = dosColumnas(
    <>
      <Panel titulo={bloqueo.bloqueado ? "Bloqueado" : "Bloquear cliente"}>
        {bloqueo.bloqueado ? (
          <p className="mb-3 text-sm text-zinc-400">
            {bloqueo.motivo}
            {bloqueo.desde ? (
              <span className="mt-1 block text-xs text-zinc-600">
                Desde {fechaCorta(bloqueo.desde)}
              </span>
            ) : null}
          </p>
        ) : (
          <p className="mb-3 text-sm text-zinc-400">
            El bot deja de responderle por completo, sin decírselo.
          </p>
        )}
        <textarea
          aria-label="Motivo"
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          rows={2}
          placeholder={
            bloqueo.bloqueado ? "Por qué se levanta el bloqueo" : "Por qué se bloquea"
          }
          className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
        />
        {error ? <p className="mt-2 text-xs text-red-400">{error}</p> : null}
        <button
          type="button"
          onClick={aplicarBloqueo}
          disabled={enCurso || motivo.trim().length < 3}
          className={`mt-3 w-full rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-[0.14em] transition-colors disabled:opacity-40 ${
            bloqueo.bloqueado
              ? "border border-zinc-700 text-zinc-300 hover:text-white"
              : "bg-red-950 text-red-300 hover:bg-red-900"
          }`}
        >
          {enCurso ? "Aplicando..." : bloqueo.bloqueado ? "Levantar bloqueo" : "Bloquear"}
        </button>
      </Panel>
      <Panel titulo="Reputación">
        <ul className="flex flex-col">
          <Linea
            etiqueta="Le calificaron"
            valor={resumen.calificacionPromedioQueRecibio?.toFixed(1) ?? "Sin datos"}
          />
          <Linea
            etiqueta="Él calificó"
            valor={resumen.calificacionPromedioQueDio?.toFixed(1) ?? "Sin datos"}
          />
          <Linea etiqueta="Reportes recibidos" valor={String(ficha.reportesRecibidos.length)} />
        </ul>
      </Panel>
    </>,
    <>
      <Panel titulo="Reportes en su contra">
        {ficha.reportesRecibidos.length === 0 ? (
          <p className="text-sm text-zinc-500">Ninguna modelo lo ha reportado.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {ficha.reportesRecibidos.map((reporte) => (
              <li
                key={reporte.id}
                className="border-b border-zinc-800/50 pb-3 last:border-b-0 last:pb-0"
              >
                <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  {fechaCorta(reporte.createdAt)} · {reporte.categoria}
                  {reporte.outcome ? ` · ${reporte.outcome}` : ""}
                </p>
                <p className="mt-1 text-sm text-zinc-300">{reporte.descripcion}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel titulo="Comprobantes duplicados">
        {ficha.comprobantesDuplicados.length === 0 ? (
          <p className="text-sm text-zinc-500">Nunca ha enviado un comprobante duplicado.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {ficha.comprobantesDuplicados.map((duplicado) => (
              <li
                key={duplicado.id}
                className="border-b border-zinc-800/50 pb-3 last:border-b-0 last:pb-0"
              >
                <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  {fechaCorta(duplicado.createdAt)} · {ETIQUETA_DE_DUPLICADO[duplicado.estado]}
                  {duplicado.monto === null ? "" : ` · ${moneda.format(duplicado.monto)}`}
                </p>
                <p className="mt-1 break-all text-sm text-zinc-300">
                  Clave {duplicado.claveRastreo}
                  {duplicado.resueltoPor ? ` · resuelto por ${duplicado.resueltoPor}` : ""}
                </p>
                {duplicado.nota ? (
                  <p className="mt-1 text-xs text-zinc-500">{duplicado.nota}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel titulo="Alertas de sentimiento">
        {ficha.alertas.length === 0 ? (
          <p className="text-sm text-zinc-500">Sin alertas en sus mensajes.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {ficha.alertas.map((alerta) => (
              <li
                key={alerta.id}
                className="border-b border-zinc-800/50 pb-3 last:border-b-0 last:pb-0"
              >
                <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  {fechaCorta(alerta.createdAt)} · {alerta.emocion}
                  {alerta.atendida ? " · atendida" : " · sin atender"}
                </p>
                <p className="mt-1 text-sm text-zinc-300">{alerta.mensaje}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>,
  );

  /* ------------------------------ Cuenta ------------------------------- */
  const v = ficha.verificacion;
  const cuentaContenido = dosColumnas(
    <>
      <TarjetaDeAccesoAdmin
        clienteId={ficha.cliente.id}
        acceso={ficha.acceso}
        puedeCambiar={puedeCambiarAcceso}
      />
      <Panel titulo="Cuenta y verificación">
        <ul className="flex flex-col">
          <Linea etiqueta="Cuenta web" valor={v.tieneCuenta ? "Sí" : "Solo por chat"} />
          <Linea etiqueta="Correo verificado" valor={v.correoAt ? fechaCorta(v.correoAt) : "No"} />
          <Linea etiqueta="Teléfono verificado" valor={v.telefonoAt ? fechaCorta(v.telefonoAt) : "No"} />
          <Linea etiqueta="Declaró ser mayor de edad" valor={v.mayorDeEdadAt ? fechaCorta(v.mayorDeEdadAt) : "No"} />
          <Linea etiqueta="Aceptó los términos" valor={v.terminosAt ? fechaCorta(v.terminosAt) : "No"} />
        </ul>
      </Panel>
      <Panel titulo="Chat y asistente">
        <ul className="flex flex-col">
          <Linea etiqueta="Conversaciones" valor={String(ficha.chat.conversaciones)} />
          <Linea
            etiqueta="Mensajes suyos / del equipo"
            valor={`${ficha.chat.mensajesDelCliente} / ${ficha.chat.mensajesDelEquipo}`}
          />
          <Linea etiqueta="Último mensaje" valor={fechaCorta(ficha.chat.ultimoMensajeAt)} />
          <Linea etiqueta="Consultas al asistente hoy" valor={String(ficha.ia.llamadasHoy)} />
          <Linea etiqueta="Última consulta al asistente" valor={fechaCorta(ficha.ia.ultimaLlamadaAt)} />
        </ul>
      </Panel>
    </>,
    <>
      <Panel titulo="Lealtad y referidos">
        <ul className="flex flex-col">
          <Linea
            etiqueta="Puntos y nivel"
            valor={
              ficha.lealtad
                ? `${ficha.lealtad.puntos}${ficha.lealtad.nivel ? ` · ${ficha.lealtad.nivel}` : ""}`
                : "Sin membresía"
            }
          />
          <Linea
            etiqueta="Amigos invitados"
            valor={`${ficha.referidos.total} · ${ficha.referidos.cuadrados} ya consumieron`}
          />
          <Linea etiqueta="Premios ganados" valor={String(ficha.referidos.premiosGanados)} />
          <Linea etiqueta="Llegó por" valor={ficha.referidos.referidoPor ?? "Por su cuenta"} />
        </ul>
      </Panel>
      <PanelDeCambios cambios={ficha.bitacora.cambios} />
    </>,
  );

  const pestanas: Pestana[] = [
    { id: "resumen", label: "Resumen", contenido: resumenContenido },
    {
      id: "servicios",
      label: "Servicios",
      cuenta: resumen.serviciosTotales,
      contenido: serviciosContenido,
    },
    { id: "modelos", label: "Modelos", contenido: modelosContenido },
    {
      id: "conducta",
      label: "Conducta",
      alerta:
        bloqueo.bloqueado ||
        ficha.reportesRecibidos.length > 0 ||
        ficha.comprobantesDuplicados.some((d) => d.estado === "pendiente"),
      contenido: conductaContenido,
    },
    { id: "cuenta", label: "Cuenta", contenido: cuentaContenido },
    {
      id: "historial",
      label: "Historial",
      cuenta: ficha.eventos.length,
      contenido: (
        <LineaDeTiempo eventos={ficha.eventos} recortados={ficha.eventosRecortados} />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-zinc-800 bg-black/40 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-[26px] font-semibold leading-none text-white">
              {nombre}
            </h1>
            <p className="mt-2 text-xs text-zinc-500">
              Cliente desde hace {ficha.cliente.diasDesdePrimerContacto} días
            </p>
          </div>
          {bloqueo.bloqueado ? <StatusBadge tone="red">Bloqueado</StatusBadge> : null}
        </div>
        <Senales senales={senalesDelCliente(ficha, bloqueo.bloqueado)} />
      </header>

      <Pestanas pestanas={pestanas} etiqueta="Secciones de la ficha del cliente" />
    </div>
  );
}
