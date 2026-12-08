import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { inicioDelRol, type RolConTutorial } from "@/lib/tutorial-portal";

/**
 * Enlace para repasar el tutorial desde Ajustes. Lleva a la pantalla de inicio
 * con `?tutorial=1`, que el proveedor detecta y limpia; repetirlo no cambia lo
 * que quedo guardado.
 */
export default function VerTutorialDeNuevo({ rol }: { rol: RolConTutorial }) {
  return (
    <Link
      href={`${inicioDelRol(rol)}?tutorial=1`}
      className="flex min-h-11 items-center justify-between rounded-2xl border border-zinc-800 bg-[#0A0A0A] px-4 py-3 text-sm font-semibold text-zinc-200 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
    >
      Ver el tutorial de nuevo
      <ChevronRight size={16} aria-hidden />
    </Link>
  );
}
