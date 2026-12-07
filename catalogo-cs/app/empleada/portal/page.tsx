import type { Metadata } from "next";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import {
  getEmployeePortalData,
  getMyWeeklyPhotos,
} from "@/lib/actions/employee-portal";
import EmployeePortalView from "@/components/empleada/EmployeePortalView";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { inicioParaRol } from "@/lib/roles";
import { getMyWorkShift } from "@/lib/actions/work-shift";
import { obtenerMisRetos } from "@/lib/actions/retos-del-personal";
import { optionalSource } from "@/lib/optional-source";
import { getEstadoTelegram } from "@/lib/actions/telegram-ubicacion";
import { sesionVigenteSinRespuesta } from "@/lib/session-probe";
import PortalNoDisponible from "@/components/ui/portal-no-disponible";

export const metadata: Metadata = {
  title: "Mi Portal -- Colombia Sexys",
  description: "Portal exclusivo para empleadas de Colombia Sexys.",
  robots: "noindex, nofollow",
  /*
   * El portal se instala en la pantalla de inicio, y de ahi sale la sesion
   * que traen los avisos push: los avisos push solo llegan a la aplicacion instalada. En
   * iPhone, ademas, `appleWebApp` no es un adorno: sin el, lo que se anade
   * a la pantalla de inicio abre como una pestaña normal y no llega nada.
   */
  manifest: "/manifest-empleada.webmanifest",
  appleWebApp: { capable: true, title: "Mi Portal", statusBarStyle: "black-translucent" },
};

interface PageProps {
  searchParams: Promise<{ seccion?: string }>;
}

/** Pestañas a las que puede apuntar un enlace. Nada mas abre el portal por defecto. */
const SECCIONES = ["resumen", "ranking", "servicios", "reputacion", "fotos", "canal", "retos"] as const;
type Seccion = (typeof SECCIONES)[number];

export default async function EmployeePortalPage({ searchParams }: PageProps) {
  const { seccion } = await searchParams;

  // Solo con sesion web: sin ella, al login; con otro rol, a su propio inicio.
  const sesion = await getCurrentUser();
  if (!sesion) {
    // Con el backend caido `getCurrentUser` tambien devuelve null: solo un 401
    // real corta la sesion; lo demas es "reintentar", no volver a iniciar sesion.
    if (await sesionVigenteSinRespuesta()) {
      return <PortalNoDisponible href="/empleada/portal" />;
    }
    redirect("/ingresar");
  }
  if (sesion.rol !== "empleada") redirect(inicioParaRol(sesion.rol));

  // La jornada y los retos no dependen del portal: van en paralelo con el.
  const [result, workShift, retos, ubicacionTelegram] = await Promise.all([
    getEmployeePortalData(),
    getMyWorkShift(),
    optionalSource(obtenerMisRetos(), [], "portal de la empleada"),
    // Sin el estado no se ofrece Telegram; el portal y la ubicacion del navegador siguen.
    optionalSource(getEstadoTelegram(), null, "portal de la empleada"),
  ]);

  if (!result.success || !result.data) {
    return <PortalNoDisponible href="/empleada/portal" mensaje={result.error} />;
  }

  /*
   * Las fotos de la semana se resuelven aqui y no en el cliente para que la
   * pestaña no aparezca vacia un instante cuando se entra directamente a ella
   * desde un aviso. Si la fuente falla se entra igual: el
   * componente sabe recargarlas por su cuenta.
   */
  const fotosSemanales = await getMyWeeklyPhotos();

  const seccionInicial: Seccion = SECCIONES.includes(seccion as Seccion)
    ? (seccion as Seccion)
    : "resumen";

  return (
    <>
      <EmployeePortalView
        initialData={result.data}
        workShift={workShift}
        weeklyPhotos={fotosSemanales.envios ?? []}
        seccionInicial={seccionInicial}
        retos={retos}
        ubicacionTelegram={ubicacionTelegram}
      />
      {/* Sin un Toaster montado, apelar, dar version, reportar y la encuesta
          no avisan ni del exito ni del fallo: sonner no pinta nada solo. */}
      <ToasterDelPanel />
    </>
  );
}
