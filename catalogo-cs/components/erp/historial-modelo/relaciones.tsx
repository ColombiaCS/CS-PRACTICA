import Link from "next/link";

import { ENLACE_ESTIRADO, FILA_CLICABLE, Panel, StatusBadge } from "@/components/erp/primitives";
import { formatCurrency } from "@/lib/calculations";
import type { EmployeeHistory } from "@/lib/types";

import { ATRIBUCION, QUIEN_CANCELA, estrellas, fechaCorta } from "@/components/erp/ficha/formato";

/** Con quien trabaja: choferes, clientes y por que se le caen los servicios. */

function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-zinc-500">{children}</p>;
}

/** `enlazada`: la fila lleva un enlace estirado (ENLACE_ESTIRADO) hacia su ficha. */
function Fila({ children, enlazada = false }: { children: React.ReactNode; enlazada?: boolean }) {
  return (
    <li
      className={`flex flex-col gap-0.5 border-b border-zinc-800/60 px-4 py-3 last:border-b-0 sm:px-5 ${enlazada ? FILA_CLICABLE : ""}`}
    >
      {children}
    </li>
  );
}

export default function Relaciones({ historial }: { historial: EmployeeHistory }) {
  const { choferes, clientes, cancelaciones } = historial;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel title="Choferes con los que viajó" subtitle="Viajes propios; Uber y DiDi no cuentan aquí" flush>
        {choferes.length === 0 ? (
          <Vacio>Todavía no ha viajado con un chofer de la empresa.</Vacio>
        ) : (
          <ul className="flex flex-col">
            {choferes.map((c) => (
              <Fila key={c.choferId} enlazada>
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    href={`/admin/drivers/${c.choferId}`}
                    className={`font-semibold text-white hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}
                  >
                    {c.nombre}
                  </Link>
                  <span className="text-[13px] tabular-nums text-zinc-300">
                    {c.viajes} {c.viajes === 1 ? "viaje" : "viajes"}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  {c.completados} completados · último {fechaCorta(c.ultimoAt)}
                </span>
                <span className="text-[11px] text-zinc-500">
                  Él la calificó: {estrellas(c.calificacionQueLeDio)} · Ella a él:{" "}
                  {estrellas(c.calificacionQueElla)}
                </span>
              </Fila>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Clientes que la piden" subtitle="Los 20 con más servicios" flush>
        {clientes.length === 0 ? (
          <Vacio>Sin clientes registrados.</Vacio>
        ) : (
          <ul className="flex flex-col">
            {clientes.map((c) => (
              <Fila key={c.clienteId} enlazada>
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    href={`/admin/clientes/${c.clienteId}`}
                    className={`min-w-0 truncate font-semibold text-white hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}
                  >
                    {c.nombre}
                  </Link>
                  <span className="shrink-0 text-[13px] tabular-nums text-zinc-300">
                    {formatCurrency(c.ingreso)}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500">
                  {c.servicios} {c.servicios === 1 ? "servicio" : "servicios"}
                  {c.cancelados ? `, ${c.cancelados} cancelados` : ""} · último{" "}
                  {fechaCorta(c.ultimoAt)}
                </span>
              </Fila>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Por qué se cancelaron" subtitle="Motivo, a quién se atribuye y quién lo registró" flush>
        {cancelaciones.length === 0 ? (
          <Vacio>Ningún servicio suyo se ha cancelado.</Vacio>
        ) : (
          <ul className="flex flex-col">
            {cancelaciones.map((c) => {
              const atribucion = ATRIBUCION[c.atribuidaA] ?? ATRIBUCION.ninguno;
              return (
                <Fila key={`${c.motivo}-${c.quien}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold text-white">{c.motivo}</span>
                    <span className="text-[13px] tabular-nums text-zinc-300">{c.cantidad}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={atribucion.tone}>{atribucion.label}</StatusBadge>
                    <span className="text-[11px] text-zinc-500">
                      Lo registró: {QUIEN_CANCELA[c.quien] ?? c.quien}
                    </span>
                  </div>
                </Fila>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
