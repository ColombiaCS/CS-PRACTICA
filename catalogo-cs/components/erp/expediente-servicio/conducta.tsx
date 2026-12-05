import Link from "next/link";

import { Panel, StatusBadge } from "@/components/erp/primitives";
import { fechaCorta } from "@/components/erp/ficha/formato";
import type { ServiceRecord } from "@/lib/types";

const APELACION: Record<string, string> = {
  pending: "apelación pendiente",
  accepted: "apelación aceptada",
  rejected: "apelación rechazada",
};

/**
 * Reportes, calificaciones, encuestas del chofer y alertas del chat de este
 * servicio. Es para leer; las decisiones (resolver un reporte, una apelacion)
 * se toman en el caso, que esta a un clic.
 */
export function ConductaDelServicio({
  servicioId,
  expediente,
}: {
  servicioId: string;
  expediente: ServiceRecord;
}) {
  const { reportes, calificaciones, encuestas, alertas } = expediente.conducta;
  const nada =
    reportes.length + calificaciones.length + encuestas.length + alertas.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-zinc-400">
          {nada
            ? "Nadie reportó ni calificó nada en este servicio."
            : "Para resolver un reporte o una apelación, abre el caso."}
        </p>
        <Link
          href={`/admin/reports/caso/${servicioId}`}
          className="rounded-xl border border-[#C5A55A]/40 px-4 py-2 text-xs font-bold uppercase tracking-[0.05em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black"
        >
          Abrir el caso
        </Link>
      </div>

      {reportes.length > 0 ? (
        <Panel title="Reportes y quejas" subtitle={`${reportes.length} en este servicio`}>
          <ul className="flex flex-col divide-y divide-zinc-800/60">
            {reportes.map((r, i) => (
              <li key={`${r.at}-${i}`} className="flex flex-col gap-1 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-red-300">
                    {r.categoria}
                  </span>
                  <StatusBadge tone={r.estado === "sin revisar" ? "amber" : "zinc"}>
                    {r.estado}
                  </StatusBadge>
                </div>
                <span className="text-[11px] text-zinc-500">
                  {fechaCorta(r.at)} · de {r.deQuien} sobre {r.sobreQuien}
                </span>
                {r.descripcion ? (
                  <p className="text-[13px] leading-relaxed text-zinc-400">{r.descripcion}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {calificaciones.length > 0 ? (
        <Panel title="Calificaciones" subtitle="Todas las que se dieron en este servicio">
          <ul className="flex flex-col divide-y divide-zinc-800/60">
            {calificaciones.map((c, i) => (
              <li key={`${c.at}-${i}`} className="flex flex-col gap-1 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[13px] text-zinc-300">
                    {c.de} <span className="text-zinc-600">a</span> {c.para}
                  </span>
                  <span
                    className={
                      c.estrellas <= 2
                        ? "font-semibold tabular-nums text-amber-300"
                        : "font-semibold tabular-nums text-[#E8D5A3]"
                    }
                  >
                    {c.estrellas} de 5
                  </span>
                </div>
                {c.comentario ? (
                  <p className="text-[13px] leading-relaxed text-zinc-400">{c.comentario}</p>
                ) : null}
                {c.apelacion ? (
                  <span className="text-[11px] text-amber-200">
                    {APELACION[c.apelacion] ?? c.apelacion}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {encuestas.length > 0 ? (
        <Panel title="Encuestas del chofer">
          <ul className="flex flex-col divide-y divide-zinc-800/60">
            {encuestas.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex flex-col gap-1 py-3 text-[13px]">
                <span className="font-semibold text-zinc-200">{e.chofer ?? "Chofer"}</span>
                <span className="text-zinc-400">
                  Vestimenta: {e.vestimenta ?? "sin dato"} · Trato: {e.trato ?? "sin dato"}
                </span>
                {e.comentario ? <p className="text-zinc-500">{e.comentario}</p> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {alertas.length > 0 ? (
        <Panel title="Alertas del chat" subtitle="Mensajes del cliente que la IA marcó">
          <ul className="flex flex-col divide-y divide-zinc-800/60">
            {alertas.map((a, i) => (
              <li key={`${a.at}-${i}`} className="flex flex-col gap-1 py-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">{fechaCorta(a.at)}</span>
                  <StatusBadge tone={a.atendida ? "zinc" : "amber"}>
                    {a.atendida ? "Atendida" : "Sin atender"}
                  </StatusBadge>
                </div>
                <p className="text-zinc-300">{a.mensaje}</p>
                {a.emocion ? <span className="text-[11px] text-zinc-500">{a.emocion}</span> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
