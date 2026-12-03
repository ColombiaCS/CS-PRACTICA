"use client";

import { useState } from "react";

/** Largo desde el que una nota se recorta; el resto se abre a peticion. */
const LIMITE = 600;

/**
 * Nota o texto libre largo, recortado.
 *
 * El alta ya limita las notas a 2000 caracteres, pero las que entraron antes
 * llegan de 100 KB y empujaban la lista del jefe a mas de 100.000 caracteres de
 * pagina (JEF-08). Se recorta en el cliente y el texto completo queda a un
 * toque, sin perder nada.
 *
 * Con `cargarCompleta` el texto que llega ya viene recortado desde el backend:
 * recortar solo en el cliente deja los 100 KB en el payload de la pagina, asi
 * que el resto se pide recien al pulsar "Ver completa".
 */
export default function NotaTruncada({
  texto,
  className,
  recortada = false,
  cargarCompleta,
}: {
  texto: string;
  className?: string;
  /** El texto recibido ya es un extracto; hay mas que `cargarCompleta` trae. */
  recortada?: boolean;
  cargarCompleta?: () => Promise<string | null>;
}) {
  const [abierta, setAbierta] = useState(false);
  const [completa, setCompleta] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [fallo, setFallo] = useState(false);

  const larga =
    (recortada && Boolean(cargarCompleta)) || texto.length > LIMITE;
  const visible =
    abierta && completa !== null
      ? completa
      : abierta && !recortada
        ? texto
        : larga
          ? `${texto.slice(0, LIMITE).trimEnd()}...`
          : texto;

  async function alternar() {
    if (abierta) {
      setAbierta(false);
      return;
    }
    if (recortada && completa === null && cargarCompleta) {
      setCargando(true);
      setFallo(false);
      try {
        const recibida = await cargarCompleta();
        if (recibida === null) {
          setFallo(true);
          return;
        }
        setCompleta(recibida);
      } catch {
        setFallo(true);
        return;
      } finally {
        setCargando(false);
      }
    }
    setAbierta(true);
  }

  return (
    <>
      <p className={`${className ?? ""} break-words whitespace-pre-wrap`}>
        {visible}
      </p>
      {larga ? (
        <button
          type="button"
          onClick={alternar}
          disabled={cargando}
          aria-expanded={abierta}
          className="mt-1 min-h-8 text-[11px] font-semibold uppercase tracking-wider text-[#C5A55A] hover:text-[#E8D5A3] disabled:opacity-50"
        >
          {cargando ? "Cargando..." : abierta ? "Ver menos" : "Ver completa"}
        </button>
      ) : null}
      {fallo ? (
        <p role="alert" className="text-[11px] text-red-300">
          No se pudo cargar la nota completa.
        </p>
      ) : null}
    </>
  );
}
