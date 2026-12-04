import { Badge } from "@/components/ui/badge";
import LiveMapDynamic from "@/components/dashboard/LiveMapDynamic";
import PageHeader from "@/components/ui/page-header";
import DineroChofer from "@/components/erp/dinero-chofer";
import { getDriversMoneyOverview } from "@/app/admin/dinero/actions";
import { getDriverReport } from "@/app/admin/liquidations/actions";
import { getCurrentUser } from "@/lib/auth";
import { getDriver } from "@/lib/data/drivers";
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

export default async function DriverDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { start, end } = await searchParams;
  const driver = await getDriver(id);
  const ahora = new Date();

  /*
   * El dinero del chofer es solo del admin: el backend limita el corte de
   * choferes a admin y auditor, asi que a un jefe ni se le piden las cifras.
   * Cada fuente degrada por separado y sin ellas la seccion se omite en vez de
   * pintar una ficha en cero que parezca un chofer sin viajes.
   */
  const user = await getCurrentUser();
  const esAdmin = user?.rol === "admin";
  const semana = getOperationalWeek();
  const startDate = start || semana.startDate;
  const endDate = end || semana.endDate;
  const [reporte, resumen] = esAdmin
    ? await Promise.all([
        optionalSource(
          getDriverReport(startDate, endDate, id),
          null,
          "el corte del chofer",
        ),
        optionalSource(
          getDriversMoneyOverview(startDate, endDate),
          null,
          "el corte de choferes",
        ),
      ])
    : [null, null];

  return (
    <>
      <PageHeader title={driver.nombre} description="Perfil de chofer" />

      <section className="grid gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 xl:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-zinc-500">Teléfono</p>
              <h2 className="mt-1 text-2xl font-semibold">{driver.telefono}</h2>
            </div>
            <Badge>{driver.disponible ? "Disponible" : "No disponible"}</Badge>
          </div>

          <dl className="mt-8 space-y-5">
            <div>
              <dt className="text-sm text-zinc-500">Ubicación</dt>
              <dd>
                {driver.ubicacionLat && driver.ubicacionLng
                  ? `${driver.ubicacionLat}, ${driver.ubicacionLng}`
                  : "Sin ubicación"}
              </dd>
              <dd className="mt-1 text-sm text-zinc-500">
                {ubicacionEstaVieja(driver, ahora) ? "Ubicación vieja" : "Ubicación al día"}
                {" - "}
                {antiguedadDeUbicacion(driver.ultimaUbicacionAt, ahora)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-500">Usuario asociado</dt>
              <dd>{driver.usuario?.email ?? "Sin usuario"}</dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-500">Rol</dt>
              <dd>{driver.usuario?.rol ?? "chofer"}</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-6 xl:col-span-7">
          <h2 className="text-lg font-semibold mb-4">Mapa</h2>
          {driver.ubicacionLat && driver.ubicacionLng ? (
            <LiveMapDynamic drivers={[driver]} employees={[]} />
          ) : (
            <div className="grid h-80 place-items-center rounded-xl bg-zinc-900 text-center text-zinc-400">
              Este chofer todavía no tiene coordenadas registradas.
            </div>
          )}
        </div>
      </section>

      {esAdmin && reporte ? (
        <div className="mt-8">
          <DineroChofer
            fila={resumen?.drivers.find((item) => item.driverId === id) ?? null}
            reporte={reporte}
            startDate={startDate}
            endDate={endDate}
            esAdmin
          />
        </div>
      ) : null}
    </>
  );
}
