import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { StatusBadge } from "@/components/erp/primitives";
import Pestanas, { type Pestana } from "@/components/erp/ficha/pestanas";
import Senales from "@/components/erp/ficha/senales";
import SerieMensual, { ORO, ROJO } from "@/components/erp/ficha/serie-mensual";
import LineaDeTiempo from "@/components/erp/ficha/linea-de-tiempo";
import { PanelDeCambios, PanelDeJornada } from "@/components/erp/ficha/bitacora";
import { antiguedad } from "@/components/erp/ficha/formato";
import {
  CancelacionesDelPersonal,
  EquipoDelJefe,
  ROL,
  ResumenDelPersonal,
  senalesDelPersonal,
} from "@/components/erp/historial-personal";
import { getCurrentUser } from "@/lib/auth";
import { getStaffHistory } from "@/lib/data/personal";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

/**
 * Ficha de un jefe, admin o auditor: como atiende, su equipo, el dinero que
 * movio, lo que hizo sobre otras personas y su jornada. Solo el admin.
 */
export default async function FichaDelPersonalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol !== "admin") redirect("/admin/dashboard");

  const { id } = await params;
  const historial = await optionalSource(getStaffHistory(id), null, "la ficha del personal");
  if (!historial) notFound();

  const { persona } = historial;
  const dosColumnas = (izquierda: React.ReactNode, derecha: React.ReactNode) => (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">{izquierda}</div>
      <div className="flex min-w-0 flex-col gap-6">{derecha}</div>
    </div>
  );

  const pestanas: Pestana[] = [
    {
      id: "resumen",
      label: "Resumen",
      contenido: (
        <>
          <ResumenDelPersonal historial={historial} />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SerieMensual
              titulo="Solicitudes por mes"
              subtitulo="Completadas y canceladas, últimos 12 meses"
              datos={historial.porMes}
              barras={[
                { clave: "completados", nombre: "completadas", color: ORO },
                { clave: "cancelados", nombre: "canceladas", color: ROJO },
              ]}
            />
            <SerieMensual
              titulo="Ingreso de su equipo por mes"
              datos={historial.porMes}
              barras={[{ clave: "ingreso", nombre: "ingreso", color: ORO }]}
              esDinero
            />
          </div>
        </>
      ),
    },
    {
      id: "equipo",
      label: "Equipo",
      cuenta: historial.equipo.length,
      contenido: dosColumnas(
        <EquipoDelJefe equipo={historial.equipo} />,
        <CancelacionesDelPersonal cancelaciones={historial.cancelaciones} />,
      ),
    },
    {
      id: "jornada",
      label: "Jornada",
      contenido: <PanelDeJornada jornada={historial.bitacora.jornada} />,
    },
    {
      id: "perfil",
      label: "Perfil",
      contenido: <PanelDeCambios cambios={historial.bitacora.cambios} />,
    },
    {
      id: "historial",
      label: "Historial",
      cuenta: historial.eventos.length,
      contenido: (
        <LineaDeTiempo eventos={historial.eventos} recortados={historial.eventosRecortados} />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-black/40 p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-heading text-[26px] font-semibold leading-none text-white">
                {persona.nombre ?? "Sin nombre"}
              </h1>
              <StatusBadge tone="gold">{ROL[persona.rol] ?? persona.rol}</StatusBadge>
              <StatusBadge tone={persona.enJornada ? "green" : "amber"} dot={persona.enJornada}>
                {persona.enJornada ? "En jornada" : "Fuera de jornada"}
              </StatusBadge>
              {!persona.activo ? <StatusBadge tone="red">Desactivada</StatusBadge> : null}
            </div>
            <span className="text-xs text-zinc-500">
              {antiguedad(persona.diasEnLaEmpresa)} en la empresa
            </span>
          </div>
          <Link
            href="/admin/jefes"
            className="w-fit rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.05em] text-zinc-300 transition-colors hover:text-white"
          >
            Volver
          </Link>
        </div>
        <Senales senales={senalesDelPersonal(historial)} />
      </section>

      <Pestanas pestanas={pestanas} etiqueta="Secciones de la ficha" />
    </div>
  );
}
