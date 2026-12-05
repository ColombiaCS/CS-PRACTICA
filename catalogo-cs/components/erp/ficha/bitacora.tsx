import { Panel } from "@/components/erp/primitives";
import type { Bitacora } from "@/lib/types";

import { Cifra } from "./cifras";
import { fechaCorta, hora } from "./formato";

/**
 * Jornada, ubicaciones y cambios de perfil. Se guardan desde la migracion
 * `BitacoraDePersonas`: lo de antes no existe, y la ficha lo dice en vez de
 * pintar ceros que parezcan "nunca trabajo".
 */

function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-zinc-500">{children}</p>;
}

const DIA = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function PanelDeJornada({ jornada }: { jornada: Bitacora["jornada"] }) {
  if (!jornada) {
    return (
      <Panel title="Jornada">
        <p className="text-sm text-zinc-500">No tiene cuenta de acceso, así que no abre jornada.</p>
      </Panel>
    );
  }
  return (
    <Panel
      title="Jornada de los últimos 30 días"
      subtitle={
        jornada.registrosDesde
          ? `Registrada desde el ${fechaCorta(jornada.registrosDesde)}`
          : "Se registra desde esta versión; todavía no hay movimientos"
      }
      flush
    >
      <div className="grid grid-cols-3 gap-x-4 border-b border-zinc-800 px-4 sm:px-5">
        <Cifra label="Días con jornada" valor={String(jornada.diasConJornada)} />
        <Cifra label="Horas en jornada" valor={String(jornada.horasEnJornada)} />
        <Cifra label="Cierres" valor={String(jornada.cierres)} />
      </div>
      {jornada.dias.length === 0 ? (
        <Vacio>Sin aperturas ni cierres en los últimos 30 días.</Vacio>
      ) : (
        <ul className="flex flex-col">
          {jornada.dias.map((dia) => (
            <li
              key={dia.dia}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-zinc-800/60 px-4 py-2.5 last:border-b-0 sm:px-5"
            >
              <span className="w-28 text-[13px] capitalize text-zinc-300">
                {DIA.format(new Date(`${dia.dia}T12:00:00Z`))}
              </span>
              <span className="flex-1 text-[12px] text-zinc-500">
                {dia.abrio ? `abrió ${hora(dia.abrio)}` : "venía abierta"}
                {dia.cerro ? ` · cerró ${hora(dia.cerro)}` : ""}
                {dia.motivo ? ` · ${dia.motivo}` : ""}
              </span>
              <span className="text-[13px] tabular-nums text-zinc-200">{dia.horas} h</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function PanelDeUbicaciones({
  ubicaciones,
}: {
  ubicaciones: Bitacora["ubicaciones"];
}) {
  return (
    <Panel
      title="Últimas ubicaciones"
      subtitle="Un punto cada 10 minutos o al moverse más de 150 m; se guardan 90 días"
      flush
    >
      {ubicaciones.length === 0 ? (
        <Vacio>Todavía no hay ubicaciones guardadas.</Vacio>
      ) : (
        <ul className="flex flex-col">
          {ubicaciones.map((punto) => (
            <li
              key={punto.at}
              className="flex items-baseline justify-between gap-4 border-b border-zinc-800/60 px-4 py-2.5 last:border-b-0 sm:px-5"
            >
              <span className="text-[12px] text-zinc-400">
                {fechaCorta(punto.at)}, {hora(punto.at)}
              </span>
              <a
                href={`https://www.google.com/maps?q=${punto.lat},${punto.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[11px] text-[#C5A55A]/80 hover:text-[#C5A55A] hover:underline"
              >
                {punto.lat.toFixed(4)}, {punto.lng.toFixed(4)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function PanelDeCambios({ cambios }: { cambios: Bitacora["cambios"] }) {
  return (
    <Panel title="Cambios de perfil" subtitle="Qué se cambió, de qué a qué y quién lo hizo" flush>
      {cambios.length === 0 ? (
        <Vacio>Sin cambios registrados.</Vacio>
      ) : (
        <ul className="flex flex-col">
          {cambios.map((cambio, indice) => (
            <li
              key={`${cambio.at}-${indice}`}
              className="flex flex-col gap-0.5 border-b border-zinc-800/60 px-4 py-2.5 last:border-b-0 sm:px-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-[13px] font-semibold text-zinc-100">{cambio.titulo}</span>
                <span className="text-[11px] text-zinc-500">
                  {fechaCorta(cambio.at)}, {hora(cambio.at)}
                </span>
              </div>
              {cambio.antes !== null || cambio.despues !== null ? (
                <span className="break-words text-[12px] text-zinc-400">
                  {legible(cambio.antes)} <span className="text-zinc-600">a</span>{" "}
                  {legible(cambio.despues)}
                </span>
              ) : null}
              <span className="text-[11px] text-zinc-500">
                {cambio.autor ? `Por ${cambio.autor}` : "Sin autor registrado"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function legible(valor: string | null) {
  if (valor === null || valor === "") return "vacío";
  if (valor === "true") return "sí";
  if (valor === "false") return "no";
  return valor;
}
