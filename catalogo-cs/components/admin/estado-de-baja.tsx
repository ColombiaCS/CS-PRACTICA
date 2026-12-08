import { formatearFechaDeBaja } from "@/lib/baja-de-personas";
import { cn } from "@/lib/utils";

/**
 * Marca de una persona dada de baja, con la fecha. No se pinta nada si no esta
 * de baja, para que quien la use no tenga que preguntarlo antes.
 */
export default function EstadoDeBaja({
  dadoDeBajaAt,
  motivo,
  className,
}: {
  dadoDeBajaAt?: string | null;
  motivo?: string | null;
  className?: string;
}) {
  if (!dadoDeBajaAt) return null;
  const fecha = formatearFechaDeBaja(dadoDeBajaAt);
  return (
    <span
      title={motivo ?? undefined}
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full border border-red-500/40 bg-red-950/50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-300",
        className,
      )}
    >
      Dada de baja{fecha ? ` · ${fecha}` : ""}
    </span>
  );
}
