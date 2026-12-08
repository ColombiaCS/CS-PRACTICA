import type { Metadata } from "next";
import AvisoDeNotificaciones from "@/components/pwa/AvisoDeNotificaciones";
import { redirect } from "next/navigation";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import AuditorLayoutClient from "@/components/auditor/AuditorLayoutClient";
import { getCurrentUser } from "@/lib/auth";
import { inicioParaRol, puedeEntrarEn } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Auditoría -- Colombia Sexys",
  robots: "noindex, nofollow",
};

/*
 * El middleware ya filtra por rol; esta comprobacion cubre el caso de que se
 * sirva sin pasar por el (backend incomunicado) y evita pintar el marco a quien
 * no le toca. La autorizacion real, y la solo lectura, las impone el backend.
 */
export default async function AuditorLayout({ children }: { children: React.ReactNode }) {
  const usuario = await getCurrentUser();
  if (!usuario) redirect("/ingresar");
  if (!puedeEntrarEn("auditor", usuario.rol)) redirect(inicioParaRol(usuario.rol));

  return (
    <AuditorLayoutClient>
      <AvisoDeNotificaciones className="max-w-none px-0" />
      {children}
      <ToasterDelPanel />
    </AuditorLayoutClient>
  );
}
