import { redirect } from "next/navigation";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";

import SeccionSeguridad from "@/components/cuenta/SeccionSeguridad";
import PaginaDeAvisos from "@/components/ui/PaginaDeAvisos";
import { getCurrentUser } from "@/lib/auth";
import VerTutorialDeNuevo from "@/components/tutorial/VerTutorialDeNuevo";
import PanelDeAyuda from "@/components/ayuda/PanelDeAyuda";

export const metadata = {
  title: "Avisos -- Portal de chofer",
  robots: "noindex, nofollow",
};

export default async function ChoferAjustesPage() {
  const sesion = await getCurrentUser();
  if (!sesion) redirect("/ingresar");

  return (
    <div className="min-h-dvh bg-[#0B0D13] p-4 pt-[calc(1rem+env(safe-area-inset-top))] text-gray-100 sm:p-6 sm:pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <PaginaDeAvisos volverA="/chofer/portal" volverTexto="Mi portal">
        {sesion.rol === "chofer" ? <VerTutorialDeNuevo rol="chofer" /> : null}
        <PanelDeAyuda
          conRotulo
          etiqueta="Abrir la ayuda"
          className="flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 px-4 text-gray-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
        />
        <SeccionSeguridad email={sesion.email} />
      </PaginaDeAvisos>
      <ToasterDelPanel />
    </div>
  );
}
