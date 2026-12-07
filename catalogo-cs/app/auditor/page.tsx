import Link from "next/link";
import { Banknote, Flag, MessageSquareWarning, Star } from "lucide-react";

import {
  ErpPageHeader,
  TARJETA_CLICABLE,
  ENLACE_ESTIRADO,
} from "@/components/erp/primitives";

/**
 * Portada del auditor: cuatro lecturas, ninguna con acciones. Cada tarjeta es
 * un solo enlace estirado hacia su area.
 */
const AREAS = [
  {
    href: "/auditor/dinero",
    titulo: "Dinero del personal",
    texto: "Cortes, efectivo, deudas y saldos de empleadas y choferes.",
    icono: Banknote,
  },
  {
    href: "/auditor/reportes",
    titulo: "Reportes",
    texto:
      "Reportes de conducta contra empleadas, choferes, clientes y jefes, y los reportes de modelos con su tolerancia.",
    icono: Flag,
  },
  {
    href: "/auditor/quejas",
    titulo: "Quejas",
    texto:
      "Quejas de clientes, sanciones y multas, apelaciones y alertas de sentimiento.",
    icono: MessageSquareWarning,
  },
  {
    href: "/auditor/calificaciones",
    titulo: "Calificaciones",
    texto:
      "Calificaciones en los cuatro sentidos, promedio por persona, historial y apelaciones.",
    icono: Star,
  },
] as const;

export default function AuditorPage() {
  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Auditoría"
        description="Consulta de todo el sistema en solo lectura."
      />
      <ul className="grid gap-4 sm:grid-cols-2">
        {AREAS.map(({ href, titulo, texto, icono: Icono }) => (
          <li
            key={href}
            className={`flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 ${TARJETA_CLICABLE}`}
          >
            <Icono className="h-5 w-5 text-[#C5A55A]" aria-hidden="true" />
            <Link
              href={href}
              className={`w-fit font-heading text-lg font-semibold text-white hover:text-[#E8D5A3] ${ENLACE_ESTIRADO}`}
            >
              {titulo}
            </Link>
            <p className="text-[13px] leading-relaxed text-zinc-500">{texto}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
