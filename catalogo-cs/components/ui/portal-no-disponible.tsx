import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/**
 * Pantalla de un portal que no pudo cargar. Es un fallo de carga, no de
 * acceso: la sesion sigue viva y el boton solo vuelve a pedir la pagina.
 */
export default function PortalNoDisponible({
  href,
  mensaje,
}: {
  href: string;
  mensaje?: string;
}) {
  return (
    <div className="min-h-dvh bg-[#0d0f12] text-white flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 mb-4">
        <AlertTriangle size={28} />
      </div>
      <h1 className="font-heading text-2xl font-semibold text-red-400 mb-2">
        No se pudo cargar tu portal
      </h1>
      <p className="text-sm text-gray-400 max-w-md mb-6">
        {mensaje ||
          "Vuelve a intentarlo en unos minutos. Si el problema continúa, cierra sesión y vuelve a entrar."}
      </p>
      <Link
        href={href}
        className="inline-flex min-h-11 items-center rounded-xl border border-[#C5A55A]/70 px-5 text-xs font-semibold uppercase tracking-[0.14em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black"
      >
        Volver a intentar
      </Link>
    </div>
  );
}
