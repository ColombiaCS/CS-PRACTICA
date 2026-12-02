import type { Metadata } from "next";
import ToasterDelPanel from "@/components/ui/ToasterDelPanel";
import { getDriverPortalData } from "@/lib/actions/driver-portal";
import DriverPortalView from "@/components/chofer/DriverPortalView";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { inicioParaRol } from "@/lib/roles";
import { getMyWorkShift } from "@/lib/actions/work-shift";
import { obtenerMisRetos } from "@/lib/actions/retos-del-personal";
import { optionalSource } from "@/lib/optional-source";
import { sesionVigenteSinRespuesta } from "@/lib/session-probe";
import PortalNoDisponible from "@/components/ui/portal-no-disponible";

export const metadata: Metadata = {
  title: "Mi Portal -- Colombia Sexys",
  description: "Portal exclusivo para choferes de Colombia Sexys.",
  robots: "noindex, nofollow",
  /*
   * El portal se instala en la pantalla de inicio, y de ahi sale la sesion
   * que traen los avisos push: los avisos push solo llegan a la aplicacion instalada. En
   * iPhone, ademas, `appleWebApp` no es un adorno: sin el, lo que se anade
   * a la pantalla de inicio abre como una pestaña normal y no llega nada.
   */
  manifest: "/manifest-chofer.webmanifest",
  appleWebApp: { capable: true, title: "Portal CS", statusBarStyle: "black-translucent" },
};

interface PageProps {
  searchParams: Promise<{ seccion?: string }>;
}

/** Pestañas a las que puede apuntar un enlace. Nada mas abre el portal por defecto. */
const SECCIONES = ["resumen", "ranking", "viajes", "reputacion", "retos"] as const;
type Seccion = (typeof SECCIONES)[number];

export default async function DriverPortalPage({ searchParams }: PageProps) {
  const { seccion } = await searchParams;

  // Solo con sesion web: sin ella, al login; con otro rol, a su propio inicio.
  const sesion = await getCurrentUser();
  if (!sesion) {
    // Con el backend caido `getCurrentUser` tambien devuelve null: solo un 401
    // real corta la sesion; lo demas es "reintentar", no volver a iniciar sesion.
    if (await sesionVigenteSinRespuesta()) {
      return <PortalNoDisponible href="/chofer/portal" />;
    }
    redirect("/ingresar");
  }
  if (sesion.rol !== "chofer") redirect(inicioParaRol(sesion.rol));

  // La jornada y los retos no dependen del portal: van en paralelo con el.
  const [result, workShift, retos] = await Promise.all([
    getDriverPortalData(),
    getMyWorkShift(),
    optionalSource(obtenerMisRetos(), [], "portal del chofer"),
  ]);

  if (!result.success || !result.data) {
    return <PortalNoDisponible href="/chofer/portal" mensaje={result.error} />;
  }

  const seccionInicial: Seccion = SECCIONES.includes(seccion as Seccion)
    ? (seccion as Seccion)
    : "resumen";

  return (
    <>
      <DriverPortalView
        initialData={result.data}
        workShift={workShift}
        retos={retos}
        seccionInicial={seccionInicial}
      />
      {/* Sin un Toaster montado, apelar, dar version, reportar y la encuesta
          no avisan ni del exito ni del fallo: sonner no pinta nada solo. */}
      <ToasterDelPanel />
    </>
  );
}
