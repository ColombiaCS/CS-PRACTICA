import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { APP_LOCALE } from "@/lib/locale";
import {
  getOperationalWeek,
  getOperationalWeekPeriod,
  shiftOperationalWeek,
} from "@/lib/week-range";

/** Fecha de calendario sin zona: se lee tal cual, sin desplazarla por la del equipo. */
function corta(fecha: string) {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(new Date(`${fecha}T00:00:00Z`));
}

/** Semana operativa contigua a la que se muestra, o `null` si cae en el futuro. */
export function semanaVecina(startDate: string, pasos: -1 | 1, hoy = new Date()) {
  // Mediodia UTC cae el mismo dia calendario en Mexico: no cruza la medianoche.
  const referencia = new Date(`${startDate}T12:00:00Z`);
  const vecina = getOperationalWeek(shiftOperationalWeek(referencia, pasos));
  const actual = getOperationalWeek(hoy);
  if (vecina.startDate > actual.startDate) return null;
  return vecina;
}

/**
 * Selector de semana por enlaces.
 *
 * Navega con `?start&end` y no con estado: la pagina se resuelve en servidor y
 * una semana es una direccion que se puede guardar o compartir. El mismo
 * selector sirve al listado, a las fichas y a las del auditor, que solo cambian
 * el destino de `hrefPara`.
 */
export default function SelectorDeSemana({
  startDate,
  endDate,
  hrefPara,
  className,
}: {
  startDate: string;
  endDate: string;
  /** Destino de una semana; conserva las demas opciones de la pantalla. */
  hrefPara: (startDate: string, endDate: string) => string;
  className?: string;
}) {
  const anterior = semanaVecina(startDate, -1);
  const siguiente = semanaVecina(startDate, 1);
  const actual = getOperationalWeek();
  const esActual = startDate === actual.startDate;
  const { weekLabel } = getOperationalWeekPeriod(
    new Date(`${startDate}T12:00:00Z`),
  );
  const numero = weekLabel.split("-W")[1];

  const flecha =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 transition-colors";

  return (
    <nav
      aria-label="Semana"
      className={cn("flex items-center gap-2", className)}
    >
      {anterior ? (
        <Link
          href={hrefPara(anterior.startDate, anterior.endDate)}
          aria-label="Semana anterior"
          className={cn(flecha, "hover:border-[#C5A55A]/50 hover:text-[#C5A55A]")}
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
      ) : null}

      <div className="min-w-0 flex-1 text-center sm:flex-none sm:px-4">
        <p className="font-heading text-sm font-semibold text-[#E8D5A3]">
          Semana {numero}
        </p>
        <p className="text-[11px] text-zinc-500">
          {corta(startDate)} al {corta(endDate)}
        </p>
      </div>

      {siguiente ? (
        <Link
          href={hrefPara(siguiente.startDate, siguiente.endDate)}
          aria-label="Semana siguiente"
          className={cn(flecha, "hover:border-[#C5A55A]/50 hover:text-[#C5A55A]")}
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : (
        <span
          aria-hidden="true"
          className={cn(flecha, "cursor-not-allowed opacity-30")}
        >
          <ChevronRight className="h-4 w-4" />
        </span>
      )}

      {esActual ? null : (
        <Link
          href={hrefPara(actual.startDate, actual.endDate)}
          className="hidden rounded-xl border border-zinc-800 px-3 py-2.5 text-[11px] font-semibold text-zinc-400 transition-colors hover:border-[#C5A55A]/50 hover:text-[#C5A55A] sm:block"
        >
          Esta semana
        </Link>
      )}
    </nav>
  );
}
