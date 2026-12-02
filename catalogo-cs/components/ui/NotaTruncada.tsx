"use client";

import { useState } from "react";

/** Largo desde el que una nota se recorta; el resto se abre a peticion. */
const LIMITE = 600;

/**
 * Nota de servicio en texto libre, recortada.
 *
 * El alta ya limita las notas a 2000 caracteres, pero las que entraron antes
 * llegan de 100 KB y empujaban la lista del jefe a mas de 100.000 caracteres de
 * pagina (JEF-08). Se recorta en el cliente y el texto completo queda a un
 * toque, sin perder nada.
 */
export default function NotaTruncada({
  texto,
  className,
}: {
  texto: string;
  className?: string;
}) {
  const [abierta, setAbierta] = useState(false);
  const larga = texto.length > LIMITE;

  return (
    <>
      <p className={`${className ?? ""} break-words whitespace-pre-wrap`}>
        {larga && !abierta ? `${texto.slice(0, LIMITE).trimEnd()}...` : texto}
      </p>
      {larga ? (
        <button
          type="button"
          onClick={() => setAbierta((valor) => !valor)}
          aria-expanded={abierta}
          className="mt-1 min-h-8 text-[11px] font-semibold uppercase tracking-wider text-[#C5A55A] hover:text-[#E8D5A3]"
        >
          {abierta ? "Ver menos" : "Ver completa"}
        </button>
      ) : null}
    </>
  );
}
