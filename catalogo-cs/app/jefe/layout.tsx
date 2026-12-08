import type { Metadata } from "next";
import AvisoDeNotificaciones from "@/components/pwa/AvisoDeNotificaciones";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import JefeLayoutClient from "@/components/jefe/JefeLayoutClient";
import TurnoDePrimerUso from "@/components/tutorial/TurnoDePrimerUso";
import AvisosDeComprobantes from "@/components/erp/comprobantes/avisos-de-comprobantes";
import BloqueDeComprobantes from "@/components/erp/comprobantes/bloque-de-comprobantes";
import AvisosDeDuplicados from "@/components/erp/duplicados/avisos-de-duplicados";
import BloqueDeDuplicados from "@/components/erp/duplicados/bloque-de-duplicados";
import { getCurrentUser } from "@/lib/auth";

/*
 * El manifiesto se declara aqui y no en el layout raiz: el catalogo publico no
 * tiene por que ofrecerse como aplicacion instalable, y su `start_url` apunta
 * al panel. En iPhone, ademas, instalarlo es la unica forma de recibir avisos
 * push, asi que `appleWebApp` no es un adorno.
 */
export const metadata: Metadata = {
  title: "Panel de jefe -- Colombia Sexys",
  robots: "noindex, nofollow",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Panel CS", statusBarStyle: "black-translucent" },
};

export default async function JefeLayout({ children }: { children: React.ReactNode }) {
  const usuario = await getCurrentUser();
  // El admin que entra a /jefe ve todo y resuelve desde su propia ruta.
  const base = usuario?.rol === "admin" ? "/admin" : "/jefe";
  const panel = (
    <JefeLayoutClient>
      <AvisoDeNotificaciones className="max-w-none px-0" />
      <BloqueDeComprobantes base={base} />
      <BloqueDeDuplicados base={base} />
      <AvisosDeComprobantes base={base} />
      <AvisosDeDuplicados base={base} />
      {children}
      <ToasterDelPanel />
    </JefeLayoutClient>
  );
  // El admin tambien entra a /jefe, pero el tutorial es solo del jefe.
  return usuario?.rol === "jefe" ? (
    <TurnoDePrimerUso rol="jefe" usuarioId={usuario.id}>
      {panel}
    </TurnoDePrimerUso>
  ) : (
    panel
  );
}
