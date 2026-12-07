import type { ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/calculations";
import { ENLACE_ESTIRADO, FILA_CLICABLE } from "@/components/erp/primitives";

/**
 * Una fila de la cuenta. El importe es una magnitud sin signo: el signo dice si
 * suma o resta, igual que lo devuelve el servidor (`FilaDeCuenta`).
 */
export interface FilaLineal {
  clave: string;
  etiqueta: string;
  signo: "+" | "-";
  importe: number;
  /** Explica de donde sale la cifra; en movil va debajo de la etiqueta. */
  ayuda?: string;
  /** Detalle de la fila: lleva a la seccion que la desglosa. */
  href?: string;
  /** Igual que `href`, para cuando la seccion es una pestana de la misma pagina. */
  onAbrir?: () => void;
}

/**
 * Cuenta que se lee de arriba abajo: filas con signo y un subtotal con "=".
 *
 * No suma nada: recibe filas y subtotal ya calculados por el servidor, porque
 * una suma de importes en el cliente es justo lo que hacia que cada pantalla
 * tuviera su propia cuenta. Una fila con importe cero no aparece; el subtotal
 * siempre, para que la cuenta no pierda su resultado.
 */
export default function CuentaLineal({
  titulo,
  filas,
  total,
  nota,
  className,
}: {
  titulo?: string;
  filas: FilaLineal[];
  total: { etiqueta: string; importe: number; ayuda?: string };
  /** Pie de la seccion: una aclaracion o una cifra que no entra en la suma. */
  nota?: ReactNode;
  className?: string;
}) {
  const visibles = filas.filter((fila) => fila.importe !== 0);

  return (
    <section className={cn("flex flex-col", className)}>
      {titulo ? (
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
          {titulo}
        </h3>
      ) : null}

      <ul>
        {visibles.map((fila) => (
          <li
            key={fila.clave}
            className={cn(
              "flex items-baseline gap-3 border-b border-zinc-800/55 py-2.5",
              (fila.href || fila.onAbrir) && FILA_CLICABLE,
            )}
          >
            <span
              aria-hidden="true"
              className="w-4 shrink-0 text-center text-[13px] text-zinc-600"
            >
              {fila.signo === "-" ? "−" : "+"}
            </span>
            <div className="min-w-0 flex-1">
              {fila.href ? (
                <Link
                  href={fila.href}
                  className={`text-[13px] text-zinc-300 transition-colors hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}
                >
                  {fila.etiqueta}
                </Link>
              ) : fila.onAbrir ? (
                <button
                  type="button"
                  onClick={fila.onAbrir}
                  className={`text-left text-[13px] text-zinc-300 underline decoration-zinc-700 underline-offset-4 transition-colors hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}
                >
                  {fila.etiqueta}
                </button>
              ) : (
                <span className="text-[13px] text-zinc-300">{fila.etiqueta}</span>
              )}
              {fila.ayuda ? (
                <p className="text-[11px] leading-tight text-zinc-600">
                  {fila.ayuda}
                </p>
              ) : null}
            </div>
            <span
              className={cn(
                "shrink-0 text-[13px] tabular-nums",
                fila.signo === "-" ? "text-zinc-400" : "text-zinc-100",
              )}
            >
              {/* El signo lo da la columna de la izquierda; aqui va la magnitud. */}
              <span className="sr-only">
                {fila.signo === "-" ? "menos " : "más "}
              </span>
              {formatCurrency(fila.importe)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-1 flex items-baseline gap-3 rounded-lg border border-[#C5A55A]/35 bg-[#C5A55A]/[0.05] px-2 py-2.5">
        <span
          aria-hidden="true"
          className="w-4 shrink-0 text-center text-[13px] text-[#C5A55A]"
        >
          =
        </span>
        <div className="min-w-0 flex-1">
          <span className="text-[13px] font-semibold text-zinc-100">
            {total.etiqueta}
          </span>
          {total.ayuda ? (
            <p className="text-[11px] leading-tight text-zinc-500">
              {total.ayuda}
            </p>
          ) : null}
        </div>
        <span className="shrink-0 font-heading text-base font-semibold tabular-nums text-[#E8D5A3]">
          {formatCurrency(total.importe)}
        </span>
      </div>

      {nota ? (
        <div className="mt-2 text-[11px] leading-snug text-zinc-500">{nota}</div>
      ) : null}
    </section>
  );
}
