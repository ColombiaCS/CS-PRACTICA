"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";

import type { EstadoDeAcceso } from "@/lib/acceso-cliente";
import { getClientes } from "@/lib/actions/clientes";
import {
  ETIQUETA_DE_ESTADO,
  InsigniaDeAcceso,
} from "./cambio-de-acceso";
import type { ClienteResumen } from "@/lib/types";
import { APP_LOCALE } from "@/lib/locale";
import {
  ENLACE_ESTIRADO,
  FILA_CLICABLE,
} from "@/components/erp/primitives";

/**
 * Listado de clientes con buscador.
 *
 * La busqueda va contra el servidor y no filtrando en memoria: la tabla de
 * clientes crece sin techo y traerla entera al navegador para filtrarla seria
 * lento justo cuando mas gente hay. Busca por nombre.
 */
export default function ClientesListado({
  inicial,
  total,
}: {
  inicial: ClienteResumen[];
  total: number;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [clientes, setClientes] = useState(inicial);
  const [totalActual, setTotalActual] = useState(total);
  const [acceso, setAcceso] = useState<EstadoDeAcceso | "">("");
  const [cargando, startTransition] = useTransition();

  useEffect(() => {
    const termino = busqueda.trim();
    // Se espera a que deje de teclear: una consulta por letra no aporta nada.
    const temporizador = setTimeout(() => {
      startTransition(async () => {
        const pagina = await getClientes(termino || undefined, 50, 0, acceso || undefined);
        setClientes(pagina.items);
        setTotalActual(pagina.total);
      });
    }, 300);
    return () => clearTimeout(temporizador);
  }, [busqueda, acceso]);

  const fecha = (valor: string) =>
    new Date(valor).toLocaleDateString(APP_LOCALE, {
      timeZone: "America/Mexico_City",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--font-cormorant)] text-3xl text-white">
            Clientes
          </h1>
          <p className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500">
            {totalActual} registrados
          </p>
        </div>
        <select
          aria-label="Filtrar por acceso"
          value={acceso}
          onChange={(evento) => setAcceso(evento.target.value as EstadoDeAcceso | "")}
          className="min-h-11 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-[#C5A55A] focus:outline-none"
        >
          <option value="">Todos los accesos</option>
          {(Object.keys(ETIQUETA_DE_ESTADO) as EstadoDeAcceso[]).map((estado) => (
            <option key={estado} value={estado}>
              {ETIQUETA_DE_ESTADO[estado]}
            </option>
          ))}
        </select>
        <input aria-label="Buscar por nombre"
          type="search"
          value={busqueda}
          onChange={(evento) => setBusqueda(evento.target.value)}
          placeholder="Buscar por nombre"
          className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#C5A55A] focus:outline-none"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-[0.14em] text-zinc-500">
              <th className="px-5 py-3 font-semibold">Cliente</th>
              <th className="px-5 py-3 font-semibold">Primer contacto</th>
              <th className="px-5 py-3 font-semibold">Acceso</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {cargando && clientes.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-10 text-center text-zinc-500">
                  Buscando...
                </td>
              </tr>
            ) : clientes.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-10 text-center text-zinc-500">
                  {busqueda.trim()
                    ? `Ningún cliente coincide con "${busqueda.trim()}".`
                    : "Todavía no hay clientes registrados."}
                </td>
              </tr>
            ) : (
              clientes.map((cliente) => (
                <tr
                  key={cliente.id}
                  className={`border-b border-zinc-800/50 last:border-b-0 ${FILA_CLICABLE}`}
                >
                  <td className="px-5 py-3.5 text-white">
                    {cliente.nombre || (
                      <span className="text-zinc-600">Sin nombre</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-zinc-500">
                    {fecha(cliente.primerContactoAt)}
                  </td>
                  <td className="px-5 py-3.5">
                    {cliente.usuarioId && cliente.accesoEstado ? (
                      <InsigniaDeAcceso estado={cliente.accesoEstado} />
                    ) : (
                      <span className="text-zinc-600">Sin cuenta</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <Link
                      href={`/admin/clientes/${cliente.id}`}
                      className={`text-xs font-bold uppercase tracking-[0.14em] text-[#C5A55A] transition-colors hover:text-[#E8D5A3] ${ENLACE_ESTIRADO}`}
                    >
                      Ver ficha
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
