import Link from "next/link";

import { rutaDeComprobantes } from "@/lib/comprobantes-por-autorizar";
import { getComprobantesPorAutorizar } from "@/lib/data/comprobantes-por-autorizar";
import { optionalSource } from "@/lib/optional-source";

/**
 * Bloque visible de comprobantes por autorizar. Sin pendientes no ocupa espacio.
 * Si la fuente cae se oculta: un aviso que no carga no debe tumbar el panel.
 */
export default async function BloqueDeComprobantes({ base }: { base: "/admin" | "/jefe" }) {
  const lista = await optionalSource(getComprobantesPorAutorizar(), null, "comprobantes por autorizar");
  const pendientes = lista?.pendientes ?? 0;
  if (pendientes === 0) return null;

  return (
    <section
      aria-label="Comprobantes por autorizar"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C5A55A]/40 bg-[#C5A55A]/10 px-4 py-3"
    >
      <p className="text-sm text-[#E8D5A3]">
        <span className="font-semibold tabular-nums">{pendientes}</span>{" "}
        {pendientes === 1
          ? "comprobante de transferencia espera tu autorización"
          : "comprobantes de transferencia esperan tu autorización"}
      </p>
      <Link
        href={rutaDeComprobantes(base)}
        className="rounded-lg border border-[#C5A55A]/60 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#E8D5A3] transition-colors hover:bg-[#C5A55A] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A55A]"
      >
        Revisar
      </Link>
    </section>
  );
}
