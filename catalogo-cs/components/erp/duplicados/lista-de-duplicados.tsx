import Link from "next/link";

import { Panel, StatusBadge, codigoServicio, type BadgeTone } from "@/components/erp/primitives";
import { formatCurrency } from "@/lib/calculations";
import {
  ETIQUETA_DE_DUPLICADO,
  rutaDelDuplicado,
  type BaseDelPanel,
  type EstadoDeDuplicado,
  type FilaDeDuplicado,
} from "@/lib/duplicados";
import { APP_LOCALE, APP_TIME_ZONE } from "@/lib/locale";

const TONO: Record<EstadoDeDuplicado, BadgeTone> = {
  pendiente: "amber",
  aprobado: "green",
  descartado: "red",
};

export function fechaHora(iso: string) {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Lista de incidentes; cada fila lleva a la pantalla de accion. */
export default function ListaDeDuplicados({
  base,
  items,
}: {
  base: BaseDelPanel;
  items: FilaDeDuplicado[];
}) {
  return (
    <Panel title="Comprobantes duplicados">
      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">
          No hay comprobantes duplicados.
        </p>
      ) : (
        <ul className="flex flex-col">
          {items.map((fila) => (
            <li
              key={fila.id}
              className="border-b border-zinc-800/60 last:border-b-0"
            >
              <Link
                href={rutaDelDuplicado(base, fila.id)}
                className="flex flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:text-[#C5A55A]"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold text-white">
                    {fila.cliente ?? "Cliente sin nombre"}
                  </span>
                  <span className="text-xs text-zinc-500">
                    {fechaHora(fila.creadoAt)}
                    {fila.servicioId ? ` · ${codigoServicio(fila.servicioId)}` : ""}
                    {fila.monto == null ? "" : ` · ${formatCurrency(fila.monto)}`}
                  </span>
                </span>
                <StatusBadge tone={TONO[fila.estado]}>
                  {ETIQUETA_DE_DUPLICADO[fila.estado]}
                </StatusBadge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
