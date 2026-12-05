import type { ReactNode } from "react";

import { Panel } from "@/components/erp/primitives";
import { cn } from "@/lib/cn";

/**
 * Cifras agrupadas por la pregunta que responden (permanencia, rendimiento,
 * confiabilidad...). Solo se colorea la cifra que cruza un umbral: si todo
 * tiene color, nada destaca.
 */

export function Cifra({
  label,
  valor,
  nota,
  alerta,
}: {
  label: string;
  valor: string;
  nota?: string;
  alerta?: "atencion" | "grave";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-b border-zinc-800/60 py-2.5">
      <span className="text-[11px] text-zinc-500">{label}</span>
      <span
        className={cn(
          "font-heading text-xl font-semibold tabular-nums text-white",
          alerta === "atencion" && "text-amber-300",
          alerta === "grave" && "text-red-400",
        )}
      >
        {valor}
      </span>
      {nota ? <span className="text-[11px] text-zinc-500">{nota}</span> : null}
    </div>
  );
}

export function GrupoDeCifras({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <Panel title={titulo}>
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">{children}</div>
    </Panel>
  );
}

/** Rejilla de grupos: uno por fila en el telefono, dos en escritorio. */
export function Grupos({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{children}</div>;
}

/** Marca la cifra solo si la condicion se cumple. */
export const si = (condicion: boolean, tono: "atencion" | "grave") =>
  condicion ? tono : undefined;
