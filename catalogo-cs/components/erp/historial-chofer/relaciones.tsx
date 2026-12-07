import Link from "next/link";

import { ENLACE_ESTIRADO, FILA_CLICABLE, Panel, StatusBadge } from "@/components/erp/primitives";
import type { DriverHistory } from "@/lib/types";

import { estrellas, fechaCorta } from "@/components/erp/ficha/formato";

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

/** Las modelos que ha llevado y cómo se califican entre ellos. */
export function ModelosDelChofer({ modelos }: { modelos: DriverHistory["modelos"] }) {
  return (
    <Panel title="Modelos que ha llevado" subtitle="Viajes con cada una y cómo se califican" flush>
      {modelos.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">Todavía no ha llevado a nadie.</p>
      ) : (
        <ul className="flex flex-col">
          {modelos.map((m) => (
            <li key={m.empleadaId} className={`flex flex-col gap-0.5 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5 ${FILA_CLICABLE}`}>
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/admin/modelos/${m.empleadaId}`} className={`font-semibold text-white hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}>
                  {m.nombre}
                </Link>
                <span className="text-[13px] tabular-nums text-zinc-300">
                  {m.viajes} {m.viajes === 1 ? "viaje" : "viajes"}
                </span>
              </div>
              <span className="text-[11px] text-zinc-500">
                Último {fechaCorta(m.ultimoAt)} · Ella lo calificó: {estrellas(m.calificacionQueLeDio)} · Él a ella:{" "}
                {estrellas(m.calificacionQueEl)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Turnos a los que está asignado. */
export function TurnosDelChofer({ turnos }: { turnos: DriverHistory["turnos"] }) {
  return (
    <Panel title="Turnos asignados" flush>
      {turnos.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">No tiene turnos asignados.</p>
      ) : (
        <ul className="flex flex-col">
          {turnos.map((t, indice) => (
            <li key={`${t.titulo}-${indice}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5">
              <span className="font-semibold text-white">{t.titulo}</span>
              <span className="text-[12px] text-zinc-400">
                {t.inicio} a {t.fin} · {(t.dias ?? []).map((d) => DIAS[d] ?? d).join(", ")}
              </span>
              {!t.activo ? <StatusBadge tone="zinc">Inactivo</StatusBadge> : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
