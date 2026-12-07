import type { ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import {
  ErpTable,
  FILA_CLICABLE,
  Td,
  TFootRow,
  Th,
} from "@/components/erp/primitives";

/** Columna de la tabla; la misma definicion alimenta el pie y las cifras del movil. */
export interface ColumnaDePersona<T> {
  clave: string;
  titulo: string;
  numeric?: boolean;
  celda: (fila: T) => ReactNode;
  /** Total de la columna. Sin el, la columna no lleva pie. */
  pie?: ReactNode;
}

/** Total de una cifra que ya no tiene columna propia (vive bajo el nombre). */
export interface PieExtra {
  titulo: string;
  valor: ReactNode;
}

/** Como se ve una fila en movil: el saldo grande y pocas cifras debajo. */
export interface TarjetaDePersona {
  href: string;
  nombre: string;
  meta?: string;
  estado?: ReactNode;
  /** La cifra que decide: se lee primero y en grande. */
  principal: { etiqueta: string; valor: ReactNode; negativo?: boolean };
  cifras: Array<{ etiqueta: string; valor: ReactNode }>;
}

/**
 * Lista de personas con su dinero: tarjetas por debajo de `md` y tabla desde
 * `md`. Una tabla de ocho columnas en 390 px deja leer una y media, asi que en
 * movil cada persona es una tarjeta con la cifra principal y las que la
 * explican. Las dos presentaciones salen de las mismas filas y el mismo pie.
 *
 * Las filas de la tabla son clicables enteras: la primera columna debe llevar
 * el enlace estirado (`stretched` en PersonCell o `ENLACE_ESTIRADO`) hacia la
 * misma ficha que `tarjeta(fila).href`.
 */
export default function ListaDePersonas<T>({
  filas,
  idDe,
  columnas,
  tarjeta,
  tituloDelPie,
  vacio,
  desde = "md",
  pieExtra = [],
}: {
  filas: T[];
  idDe: (fila: T) => string;
  columnas: ColumnaDePersona<T>[];
  tarjeta: (fila: T) => TarjetaDePersona;
  /** Etiqueta de la fila de totales, p. ej. "3 personas". */
  tituloDelPie: string;
  vacio: string;
  /**
   * Ancho desde el que se usa la tabla. Una de diez columnas no cabe en 768 px,
   * asi que ahi se pide `lg`; las demas se quedan en `md`.
   */
  desde?: "md" | "lg" | "xl";
  /**
   * Totales de las cifras que se movieron bajo el nombre para que la tabla
   * quepa: salen en el pie de la tabla (bajo el titulo) y en el de las tarjetas.
   */
  pieExtra?: PieExtra[];
}) {
  // Clases completas: Tailwind no resuelve nombres construidos en ejecucion.
  const soloMovil =
    desde === "xl" ? "xl:hidden" : desde === "lg" ? "lg:hidden" : "md:hidden";
  const soloTabla =
    desde === "xl"
      ? "hidden xl:block"
      : desde === "lg"
        ? "hidden lg:block"
        : "hidden md:block";
  if (!filas.length) {
    return <p className="px-5 py-10 text-center text-[13px] text-zinc-500">{vacio}</p>;
  }

  const conPie = columnas.filter((columna) => columna.pie !== undefined);

  return (
    <>
      <ul className={cn("flex flex-col gap-3 p-3", soloMovil)}>
        {filas.map((fila) => {
          const datos = tarjeta(fila);
          return (
            <li key={idDe(fila)}>
              <Link
                href={datos.href}
                className="block rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 transition-colors hover:border-[#C5A55A]/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-heading text-[15px] font-semibold text-zinc-100">
                      {datos.nombre}
                    </p>
                    {datos.meta ? (
                      <p className="truncate text-[11px] text-zinc-500">
                        {datos.meta}
                      </p>
                    ) : null}
                  </div>
                  {datos.estado}
                </div>

                <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
                  {datos.principal.etiqueta}
                </p>
                <p
                  className={cn(
                    "font-heading text-[26px] font-semibold leading-tight tabular-nums",
                    datos.principal.negativo ? "text-red-400" : "text-[#E8D5A3]",
                  )}
                >
                  {datos.principal.valor}
                </p>

                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                  {datos.cifras.map((cifra) => (
                    <div key={cifra.etiqueta} className="min-w-0">
                      <dt className="text-[10px] uppercase tracking-[0.06em] text-zinc-600">
                        {cifra.etiqueta}
                      </dt>
                      <dd className="text-[13px] tabular-nums text-zinc-300">
                        {cifra.valor}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Link>
            </li>
          );
        })}

        {conPie.length || pieExtra.length ? (
          <li className="rounded-2xl border border-[#C5A55A]/30 bg-[#C5A55A]/[0.05] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">
              {tituloDelPie}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
              {[
                ...pieExtra,
                ...conPie.map((columna) => ({
                  titulo: columna.titulo,
                  valor: columna.pie,
                })),
              ].map((total) => (
                <div key={total.titulo} className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-[0.06em] text-zinc-500">
                    {total.titulo}
                  </dt>
                  <dd className="text-[13px] font-semibold tabular-nums text-white">
                    {total.valor}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ) : null}
      </ul>

      <div className={soloTabla}>
        <ErpTable>
          <thead>
            <tr>
              {columnas.map((columna) => (
                <Th key={columna.clave} numeric={columna.numeric}>
                  {columna.titulo}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((fila) => (
              <tr key={idDe(fila)} className={FILA_CLICABLE}>
                {columnas.map((columna) => (
                  <Td key={columna.clave} numeric={columna.numeric}>
                    {columna.celda(fila)}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
          {conPie.length || pieExtra.length ? (
            <tfoot>
              <TFootRow>
                {columnas.map((columna, indice) => (
                  <Td key={columna.clave} numeric={columna.numeric}>
                    {indice === 0 ? (
                      <>
                        {tituloDelPie}
                        {pieExtra.length ? (
                          <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] font-normal text-zinc-400">
                            {pieExtra.map((total) => (
                              <span key={total.titulo}>
                                {total.titulo} {total.valor}
                              </span>
                            ))}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      columna.pie
                    )}
                  </Td>
                ))}
              </TFootRow>
            </tfoot>
          ) : null}
        </ErpTable>
      </div>
    </>
  );
}
