"use client";

import { useEffect, useState, type ReactNode } from "react";

interface Props {
  /** Cuantas personas de baja hay con la busqueda actual; con 0 no se pinta nada. */
  cantidad: number;
  /**
   * Pide abrir el apartado (por ejemplo, una busqueda cuyas coincidencias estan
   * solo entre las bajas). Solo abre: cerrarlo sigue siendo decision de quien
   * lo mira, y se vuelve a aplicar cuando la condicion cambia.
   */
  abrirAutomaticamente?: boolean;
  children: ReactNode;
}

/**
 * Apartado plegable, cerrado al cargar, donde los listados del admin guardan a
 * las personas dadas de baja para que no se mezclen con las activas.
 *
 * Es un `<details>` nativo: el teclado y los lectores de pantalla ya lo
 * entienden. Se controla con `open` solo para poder abrirlo cuando la busqueda
 * cae unicamente entre las bajas; el estado se sincroniza con `onToggle` para
 * que abrir o cerrar a mano no se pierda en el siguiente render.
 */
export default function SeccionDeBajas({
  cantidad,
  abrirAutomaticamente = false,
  children,
}: Props) {
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    if (abrirAutomaticamente) setAbierto(true);
  }, [abrirAutomaticamente]);

  if (cantidad <= 0) return null;

  return (
    <details
      open={abierto}
      onToggle={(evento) => setAbierto(evento.currentTarget.open)}
      className="mt-10 border-t border-zinc-800/80 pt-6"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 text-zinc-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C5A55A] [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-zinc-500" />
        <span className="font-heading text-sm font-bold uppercase tracking-widest">
          Dados de baja ({cantidad})
        </span>
        <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-zinc-600">
          {abierto ? "Ocultar" : "Mostrar"}
        </span>
      </summary>
      <div className="mt-5">{children}</div>
    </details>
  );
}
