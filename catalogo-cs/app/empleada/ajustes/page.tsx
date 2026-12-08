import { redirect } from "next/navigation";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";

import SeccionSeguridad from "@/components/cuenta/SeccionSeguridad";
import PaginaDeAvisos from "@/components/ui/PaginaDeAvisos";
import { getCurrentUser } from "@/lib/auth";
import VerTutorialDeNuevo from "@/components/tutorial/VerTutorialDeNuevo";
import PanelDeAyuda from "@/components/ayuda/PanelDeAyuda";
import DesvincularTelegram from "@/components/empleada/DesvincularTelegram";
import { getEstadoTelegram } from "@/lib/actions/telegram-ubicacion";
import { optionalSource } from "@/lib/optional-source";

export const metadata = {
  title: "Avisos -- Mi Portal",
  robots: "noindex, nofollow",
};

/**
 * Los avisos son de la cuenta, asi que aqui hace falta sesion propia: quien
 * entra con un enlace de un solo uso del bot no tiene un dispositivo que
 * suscribir ni ajustes que guardar.
 */
export default async function EmpleadaAjustesPage() {
  const sesion = await getCurrentUser();
  if (!sesion) redirect("/ingresar");

  const telegram = await optionalSource(getEstadoTelegram(), null, "ajustes de la empleada");

  return (
    <div className="min-h-dvh bg-[#0B0D13] p-4 pt-[calc(1rem+env(safe-area-inset-top))] text-gray-100 sm:p-6 sm:pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <PaginaDeAvisos volverA="/empleada/portal" volverTexto="Mi portal">
        {sesion.rol === "empleada" ? <VerTutorialDeNuevo rol="empleada" /> : null}
        <PanelDeAyuda
          conRotulo
          etiqueta="Abrir la ayuda"
          className="flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 px-4 text-gray-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
        />
        <SeccionSeguridad email={sesion.email} />
        {telegram && telegram.estado !== "sin_vincular" ? (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-200">
              Telegram
            </h2>
            <p className="mb-3 mt-1 text-[11px] leading-relaxed text-zinc-500">
              Tu Telegram está conectado para compartir tu ubicación. Si cambiaste
              de teléfono, desconéctalo y vuelve a conectarlo desde tu portal.
            </p>
            <DesvincularTelegram />
          </section>
        ) : null}
      </PaginaDeAvisos>
      <ToasterDelPanel />
    </div>
  );
}
