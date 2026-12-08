"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import type { EstadoDeAcceso } from "@/lib/acceso-cliente";
import {
  actualizarAjustesDeAccesoAction,
  getSolicitudesDeAcceso,
  type AccionDeAcceso,
  type AjustesDeAcceso,
  type SolicitudDeAcceso,
} from "@/lib/actions/acceso-clientes";
import { APP_LOCALE } from "@/lib/locale";
import { StatusBadge } from "@/components/erp/primitives";
import {
  ACCIONES_POR_ESTADO,
  ETIQUETA_DE_ACCION,
  ETIQUETA_DE_ESTADO,
  ETIQUETA_DE_ORIGEN,
  FormularioDeCambio,
  InsigniaDeAcceso,
} from "./cambio-de-acceso";

const FILTROS: EstadoDeAcceso[] = ["en_espera", "concedido", "rechazado", "revocado"];

const fecha = (valor: string) =>
  new Date(valor).toLocaleDateString(APP_LOCALE, {
    timeZone: "America/Mexico_City",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

/**
 * Interruptor global del acceso exclusivo y bandeja de solicitudes. Solo el
 * admin llega aqui. Encender el modo exclusivo no corta a nadie: los clientes
 * actuales quedaron concedidos al migrar y solo cambia como nacen las cuentas
 * nuevas.
 */
export default function AccesoClientesPanel({
  ajustesIniciales,
  solicitudesIniciales,
  totalInicial,
}: {
  ajustesIniciales: AjustesDeAcceso;
  solicitudesIniciales: SolicitudDeAcceso[];
  totalInicial: number;
}) {
  const [ajustes, setAjustes] = useState(ajustesIniciales);
  const [confirmando, setConfirmando] = useState(false);
  const [errorAjustes, setErrorAjustes] = useState("");
  const [filtro, setFiltro] = useState<EstadoDeAcceso>("en_espera");
  const [solicitudes, setSolicitudes] = useState(solicitudesIniciales);
  const [total, setTotal] = useState(totalInicial);
  const [accionando, setAccionando] = useState<{
    clienteId: string;
    accion: AccionDeAcceso;
  } | null>(null);
  const [cargando, startCarga] = useTransition();
  const [guardando, startGuardado] = useTransition();

  const exclusivo = ajustes.modo === "exclusivo";

  function cargar(estado: EstadoDeAcceso) {
    setFiltro(estado);
    setAccionando(null);
    startCarga(async () => {
      const pagina = await getSolicitudesDeAcceso(estado);
      setSolicitudes(pagina.items);
      setTotal(pagina.total);
    });
  }

  function guardar(
    cambios: Partial<{ modo: "abierto" | "exclusivo"; listaDeEsperaAbierta: boolean }>,
  ) {
    setErrorAjustes("");
    startGuardado(async () => {
      const resultado = await actualizarAjustesDeAccesoAction(cambios);
      if (resultado.ok) {
        setAjustes(resultado.ajustes);
        setConfirmando(false);
      } else {
        setErrorAjustes(resultado.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/clientes"
          className="text-xs font-bold uppercase tracking-[0.14em] text-zinc-500 transition-colors hover:text-[#C5A55A]"
        >
          Volver a clientes
        </Link>
        <h1 className="mt-3 font-heading text-3xl text-white">Acceso exclusivo</h1>
        <p className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500">
          {ajustes.enEspera} en espera
        </p>
      </div>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
          Ajustes
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <StatusBadge tone={exclusivo ? "gold" : "zinc"}>
            {exclusivo ? "Modo exclusivo" : "Registro abierto"}
          </StatusBadge>
          {ajustes.actualizadoPorNombre ? (
            <span className="text-xs text-zinc-500">
              Último cambio: {ajustes.actualizadoPorNombre},{" "}
              {fecha(ajustes.actualizadoAt)}
            </span>
          ) : null}
        </div>

        {confirmando ? (
          <div className="mt-4 rounded-xl border border-[#8B7635]/60 bg-black/40 p-4">
            <p className="text-sm text-zinc-300">
              {exclusivo
                ? "Al volver al registro abierto, toda cuenta nueva quedará concedida de inmediato. Las solicitudes en espera siguen en la bandeja."
                : "Al activar el modo exclusivo, las cuentas nuevas quedarán en espera hasta que las revises. Los clientes actuales conservan su acceso: nadie se corta."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={guardando}
                onClick={() => guardar({ modo: exclusivo ? "abierto" : "exclusivo" })}
                className="min-h-11 rounded-xl bg-[#C5A55A] px-4 text-xs font-bold uppercase tracking-[0.14em] text-black transition-colors hover:bg-[#D4AF37] disabled:opacity-40"
              >
                {guardando
                  ? "Guardando..."
                  : exclusivo
                    ? "Confirmar: abrir el registro"
                    : "Confirmar: modo exclusivo"}
              </button>
              <button
                type="button"
                disabled={guardando}
                onClick={() => setConfirmando(false)}
                className="min-h-11 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:text-white disabled:opacity-40"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmando(true)}
            className="mt-4 min-h-11 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
          >
            {exclusivo ? "Abrir el registro" : "Activar modo exclusivo"}
          </button>
        )}

        {exclusivo ? (
          <label className="mt-4 flex items-start gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={ajustes.listaDeEspera}
              disabled={guardando}
              onChange={(evento) =>
                guardar({ listaDeEsperaAbierta: evento.target.checked })
              }
              className="mt-1"
            />
            <span>
              Recibir solicitudes sin invitación (lista de espera abierta).
              Apagada, el registro responde que solo se admite por invitación.
            </span>
          </label>
        ) : null}
        {errorAjustes ? (
          <p role="alert" className="mt-3 text-xs text-red-400">
            {errorAjustes}
          </p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
          Solicitudes
        </h2>
        <div
          role="group"
          aria-label="Filtrar por estado"
          className="mt-4 flex flex-wrap gap-2"
        >
          {FILTROS.map((estado) => (
            <button
              key={estado}
              type="button"
              aria-pressed={filtro === estado}
              onClick={() => cargar(estado)}
              className={`min-h-11 rounded-xl border px-4 text-xs font-bold uppercase tracking-[0.14em] transition-colors ${
                filtro === estado
                  ? "border-[#C5A55A] text-[#C5A55A]"
                  : "border-zinc-800 text-zinc-400 hover:text-white"
              }`}
            >
              {ETIQUETA_DE_ESTADO[estado]}
            </button>
          ))}
        </div>

        <p className="mt-4 text-xs text-zinc-500" aria-live="polite">
          {cargando ? "Cargando..." : `${total} en este estado`}
        </p>

        {solicitudes.length === 0 && !cargando ? (
          <p className="mt-4 text-sm text-zinc-500">No hay clientes en este estado.</p>
        ) : (
          <ul className="mt-2 flex flex-col">
            {solicitudes.map((solicitud) => {
              const abierta = accionando?.clienteId === solicitud.clienteId;
              return (
                <li
                  key={solicitud.clienteId}
                  className="border-b border-zinc-800/50 py-4 last:border-b-0"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-white">
                        {solicitud.nombre || "Sin nombre"}
                      </p>
                      <p className="break-all text-xs text-zinc-500">{solicitud.email}</p>
                      <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                        {fecha(solicitud.creadoAt)} ·{" "}
                        {ETIQUETA_DE_ORIGEN[solicitud.origen] ?? solicitud.origen} ·{" "}
                        {solicitud.telefonoVerificado
                          ? "Teléfono verificado"
                          : "Teléfono sin verificar"}
                      </p>
                    </div>
                    <InsigniaDeAcceso estado={solicitud.estado} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {abierta
                      ? null
                      : ACCIONES_POR_ESTADO[solicitud.estado].map((accion) => (
                          <button
                            key={accion}
                            type="button"
                            onClick={() =>
                              setAccionando({ clienteId: solicitud.clienteId, accion })
                            }
                            className="min-h-11 rounded-xl border border-zinc-700 px-4 text-xs font-bold uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
                          >
                            {ETIQUETA_DE_ACCION[accion]}
                          </button>
                        ))}
                    <Link
                      href={`/admin/clientes/${solicitud.clienteId}`}
                      className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.14em] text-[#C5A55A] transition-colors hover:text-[#E8D5A3]"
                    >
                      Ver ficha
                    </Link>
                  </div>

                  {abierta && accionando ? (
                    <FormularioDeCambio
                      clienteId={solicitud.clienteId}
                      accion={accionando.accion}
                      onCancelar={() => setAccionando(null)}
                      onListo={() => {
                        setAccionando(null);
                        cargar(filtro);
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
