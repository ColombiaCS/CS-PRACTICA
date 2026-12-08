import Link from "next/link";

import BandaDeBaja from "@/components/admin/banda-de-baja";

import LiveMapDynamic from "@/components/dashboard/LiveMapDynamic";
import DineroChofer from "@/components/erp/dinero-chofer";
import { Panel, StatusBadge } from "@/components/erp/primitives";
import Pestanas, { type Pestana } from "@/components/erp/ficha/pestanas";
import Senales from "@/components/erp/ficha/senales";
import SerieMensual, { ORO, ROJO } from "@/components/erp/ficha/serie-mensual";
import LineaDeTiempo from "@/components/erp/ficha/linea-de-tiempo";
import {
  PanelDeCambios,
  PanelDeJornada,
  PanelDeUbicaciones,
} from "@/components/erp/ficha/bitacora";
import { antiguedad } from "@/components/erp/ficha/formato";
import {
  ModelosDelChofer,
  ResumenDelChofer,
  TurnosDelChofer,
  ViajesDelChofer,
  senalesDelChofer,
} from "@/components/erp/historial-chofer";
import { getDriversMoneyOverview } from "@/app/admin/dinero/actions";
import { getDriverReport } from "@/app/admin/liquidations/actions";
import { getCurrentUser } from "@/lib/auth";
import { getDriver, getDriverHistory } from "@/lib/data/drivers";
import { optionalSource } from "@/lib/optional-source";
import { getOperationalWeek } from "@/lib/week-range";
import {
  antiguedadDeUbicacion,
  ubicacionEstaVieja,
} from "@/lib/ubicacion-fresca";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string; end?: string }>;
};

/**
 * Ficha del chofer. Arriba quien es y sus senales; debajo, una pestana por
 * pregunta: resumen, viajes, modelos, dinero, jornada, perfil e historial.
 *
 * El dinero y el historial son solo del admin: el backend los limita, asi que
 * a un jefe ni se le piden y ve el perfil y el mapa como antes.
 */
export default async function DriverDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { start, end } = await searchParams;
  const driver = await getDriver(id);
  const ahora = new Date();

  const user = await getCurrentUser();
  const esAdmin = user?.rol === "admin";
  const semana = getOperationalWeek();
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;
  const contexto = "la ficha del chofer";
  const [reporte, resumen, historial] = esAdmin
    ? await Promise.all([
        optionalSource(getDriverReport(startDate, endDate, id), null, "el corte del chofer"),
        optionalSource(getDriversMoneyOverview(startDate, endDate), null, "el corte de choferes"),
        optionalSource(getDriverHistory(id), null, contexto),
      ])
    : [null, null, null];

  const datos = (
    <Panel title="Datos del chofer">
      <dl className="flex flex-col">
        <Dato label="Teléfono" value={driver.telefono} />
        <Dato label="Usuario asociado" value={driver.usuario?.email ?? "Sin usuario"} />
        <Dato
          label="Ubicación"
          value={
            driver.ubicacionLat && driver.ubicacionLng
              ? `${driver.ubicacionLat}, ${driver.ubicacionLng}`
              : "Sin ubicación"
          }
        />
        <Dato
          label="Ubicación al día"
          value={`${ubicacionEstaVieja(driver, ahora) ? "No" : "Sí"} · ${antiguedadDeUbicacion(driver.ultimaUbicacionAt, ahora)}`}
        />
      </dl>
    </Panel>
  );

  const mapa = (
    <Panel title="Mapa">
      {driver.ubicacionLat && driver.ubicacionLng ? (
        <LiveMapDynamic drivers={[driver]} employees={[]} />
      ) : (
        <div className="grid h-60 place-items-center rounded-xl bg-zinc-900 text-center text-zinc-400">
          Este chofer todavía no tiene coordenadas registradas.
        </div>
      )}
    </Panel>
  );

  const dosColumnas = (izquierda: React.ReactNode, derecha: React.ReactNode) => (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">{izquierda}</div>
      <div className="flex min-w-0 flex-col gap-6">{derecha}</div>
    </div>
  );

  const dinero =
    esAdmin && reporte ? (
      <DineroChofer
        fila={resumen?.drivers.find((item) => item.driverId === id) ?? null}
        reporte={reporte}
        startDate={startDate}
        endDate={endDate}
        esAdmin
      />
    ) : null;

  const pestanas: Pestana[] = historial
    ? [
        {
          id: "resumen",
          label: "Resumen",
          contenido: (
            <>
              <ResumenDelChofer historial={historial} />
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <SerieMensual
                  titulo="Viajes por mes"
                  subtitulo="Últimos 12 meses"
                  datos={historial.porMes}
                  barras={[
                    { clave: "completados", nombre: "completados", color: ORO },
                    { clave: "cancelados", nombre: "cancelados", color: ROJO },
                  ]}
                />
                <SerieMensual
                  titulo="Ganado por mes"
                  subtitulo="Pago de sus viajes completados"
                  datos={historial.porMes}
                  barras={[{ clave: "ganancia", nombre: "ganado", color: ORO }]}
                  esDinero
                />
              </div>
            </>
          ),
        },
        {
          id: "viajes",
          label: "Viajes",
          cuenta: historial.resumen.viajesTotales,
          contenido: (
            <ViajesDelChofer viajes={historial.viajes} total={historial.resumen.viajesTotales} />
          ),
        },
        {
          id: "modelos",
          label: "Modelos",
          cuenta: historial.resumen.modelosDistintas,
          contenido: <ModelosDelChofer modelos={historial.modelos} />,
        },
        ...(dinero
          ? [{ id: "dinero", label: "Dinero", contenido: dinero } satisfies Pestana]
          : []),
        {
          id: "jornada",
          label: "Jornada",
          contenido: dosColumnas(
            <>
              <PanelDeJornada jornada={historial.bitacora.jornada} />
              <TurnosDelChofer turnos={historial.turnos} />
            </>,
            <>
              {mapa}
              <PanelDeUbicaciones ubicaciones={historial.bitacora.ubicaciones} />
            </>,
          ),
        },
        {
          id: "perfil",
          label: "Perfil",
          contenido: dosColumnas(datos, <PanelDeCambios cambios={historial.bitacora.cambios} />),
        },
        {
          id: "historial",
          label: "Historial",
          cuenta: historial.eventos.length,
          contenido: (
            <LineaDeTiempo eventos={historial.eventos} recortados={historial.eventosRecortados} />
          ),
        },
      ]
    : [
        { id: "perfil", label: "Perfil", contenido: dosColumnas(datos, mapa) },
        ...(dinero
          ? [{ id: "dinero", label: "Dinero", contenido: dinero } satisfies Pestana]
          : []),
      ];

  return (
    <div className="flex flex-col gap-6">
      <BandaDeBaja
        tipo="chofer"
        id={driver.id}
        nombre={driver.nombre}
        dadoDeBajaAt={driver.usuario?.dadoDeBajaAt}
        dadoDeBajaMotivo={driver.usuario?.dadoDeBajaMotivo}
        esAdmin={esAdmin}
      />
      <section className="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-black/40 p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-heading text-[26px] font-semibold leading-none text-white">
                {driver.nombre}
              </h1>
              <StatusBadge tone={driver.disponible ? "green" : "zinc"} dot={driver.disponible}>
                {driver.disponible ? "Disponible" : "No disponible"}
              </StatusBadge>
            </div>
            <span className="text-xs text-zinc-500">
              {driver.telefono}
              {historial?.chofer.placa ? ` · placa ${historial.chofer.placa}` : ""}
              {historial ? ` · ${antiguedad(historial.chofer.diasEnLaEmpresa)} en la empresa` : ""}
            </span>
          </div>
          <Link
            href="/admin/drivers"
            className="w-fit rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.05em] text-zinc-300 transition-colors hover:text-white"
          >
            Volver
          </Link>
        </div>
        {historial ? <Senales senales={senalesDelChofer(historial)} /> : null}
      </section>

      <Pestanas pestanas={pestanas} etiqueta="Secciones de la ficha del chofer" />
    </div>
  );
}

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/50 py-[9px] last:border-b-0">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="min-w-0 break-words text-right text-[13px] font-semibold tabular-nums text-zinc-200">
        {value}
      </dd>
    </div>
  );
}
