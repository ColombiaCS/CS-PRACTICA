import NotaTruncada from "@/components/ui/NotaTruncada";
import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  Banknote,
  CreditCard,
  Scale,
  Star,
  Wallet,
} from "lucide-react";

import {
  Empty,
  ErpTable,
  KpiCard,
  KpiGrid,
  Panel,
  StatusBadge,
  Td,
  Th,
  type BadgeTone,
} from "@/components/erp/primitives";
import GaleriaFotos from "@/components/erp/galeria-fotos";
import BandaDeBaja from "@/components/admin/banda-de-baja";
import DesvincularTelegram from "@/components/empleada/DesvincularTelegram";
import {
  Relaciones,
  ResumenDeLaModelo,
  ServiciosDeLaModelo,
  senalesDeLaModelo,
} from "@/components/erp/historial-modelo";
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
import { formatCurrency } from "@/lib/calculations";
import {
  APP_LOCALE,
  APP_TIME_ZONE,
  formatearRangoDeFechas,
} from "@/lib/locale";
import type { Dossier } from "@/lib/actions/discipline";
import type {
  LiquidationDebt,
  LiquidationReport,
} from "@/components/liquidations/types";
import type {
  Employee,
  EmployeeHistory,
  EmployeeRatingComment,
} from "@/lib/types";

/**
 * Expediente completo de una modelo.
 *
 * Arriba, siempre visible, quien es y las senales que importan. Debajo, una
 * pestana por pregunta (resumen, servicios, con quien trabaja, conducta,
 * dinero, jornada, perfil e historial): son mas de quince paneles y uno debajo
 * del otro se leian como ruido. Cada bloque sigue enlazando al modulo donde se
 * opera.
 *
 * El jefe no recibe el historial completo (lo entrega el backend solo al
 * admin), asi que ve menos pestanas con lo que ya tenia.
 */

const DISPONIBILIDAD: Record<string, { label: string; tone: BadgeTone }> = {
  disponible: { label: "Disponible", tone: "green" },
  ocupada: { label: "En servicio", tone: "blue" },
  inactiva: { label: "Inactiva", tone: "zinc" },
};

const CONTENIDO: Record<string, { label: string; tone: BadgeTone }> = {
  al_dia: { label: "Al día", tone: "green" },
  atrasado: { label: "Atrasado", tone: "red" },
  pendiente_revision: { label: "Por revisar", tone: "amber" },
};

const SANCION_LABEL: Record<string, string> = {
  suspension: "Suspensión",
  permanent_ban: "Desvinculación",
  fine: "Multa económica",
};

const SANCION_ESTADO: Record<string, string> = {
  active: "Vigente",
  revoked: "Revocada",
  expired: "Cumplida",
};

const SANCION_TONE: Record<string, BadgeTone> = {
  active: "red",
  revoked: "zinc",
  expired: "green",
};

const DIRECCION_RATING: Record<string, string> = {
  client_to_employee: "Cliente a empleada",
  employee_to_client: "Empleada a cliente",
  employee_to_driver: "Empleada a chofer",
  driver_to_employee: "Chofer a empleada",
  boss_to_employee: "Jefe a empleada",
};

function fecha(iso: string | null | undefined) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat(APP_LOCALE, {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return null;
  }
}

export default function ExpedienteModelo({
  employee,
  dossier,
  debts,
  report,
  ratings,
  historial,
  startDate,
  endDate,
  esAdmin = false,
}: {
  /** Solo el admin puede desvincular el Telegram de una modelo. */
  esAdmin?: boolean;
  employee: Employee;
  dossier: Dossier | null;
  debts: LiquidationDebt[];
  report: LiquidationReport | null;
  ratings: EmployeeRatingComment[];
  /** Solo para el admin; el jefe no lo recibe. */
  historial: EmployeeHistory | null;
  startDate: string;
  endDate: string;
}) {
  const estado =
    DISPONIBILIDAD[employee.availabilityStatus ?? ""] ??
    (employee.disponible
      ? DISPONIBILIDAD.disponible
      : DISPONIBILIDAD.inactiva);

  const deudaAbierta = debts.reduce(
    (sum, debt) => sum + (debt.remainingAmount ?? 0),
    0,
  );

  const sancionesVigentes = (dossier?.sanctions ?? []).filter(
    (sancion) => sancion.status === "active",
  );

  const fotosPublicas = employee.empleadaFotos?.length ?? 0;
  const fotosExclusivas = employee.fotosExclusivas?.length ?? 0;
  const contenido = CONTENIDO[employee.weeklyContentStatus ?? ""] ?? null;

  /* ------------------------------------------------------------------ */
  /* Bloques: cada uno vive en una pestana.                              */
  /* ------------------------------------------------------------------ */

  const kpis = (
    <KpiGrid columns={5}>
      <KpiCard
        label="Calificación pública"
        icon={Star}
        value={
          employee.clientRatingAverage ?? employee.promedioCalificacion ?? "-"
        }
        footnote={`${
          employee.clientRatingCount ?? employee.totalServiciosValorados
        } opiniones`}
      />
      <KpiCard
        label="Servicios valorados"
        icon={Activity}
        value={employee.totalServiciosValorados}
        footnote="Histórico"
      />
      <KpiCard
        label="Tarifa por hora"
        icon={CreditCard}
        value={formatCurrency(employee.precioBaseHora)}
        footnote="Precio de catálogo"
      />
      <KpiCard
        label="Neto de la semana"
        icon={Banknote}
        value={formatCurrency(report?.weeklySettlement.netEmployeePay ?? 0)}
        footnote={
          report
            ? `${report.finalCut.count} servicios del ${formatearRangoDeFechas(startDate, endDate)}`
            : "Sin actividad esta semana"
        }
      />
      <KpiCard
        label="Deuda abierta"
        icon={Wallet}
        value={formatCurrency(deudaAbierta)}
        footnote={
          debts.length > 0
            ? `${debts.length} ${debts.length === 1 ? "deuda" : "deudas"} registradas`
            : "Sin deudas"
        }
      />
    </KpiGrid>
  );

  const opiniones = (
    <Panel title="Opiniones y encuestas" subtitle="Clientes y choferes" flush>
      {ratings.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">
          Todavía no tiene opiniones ni encuestas.
        </p>
      ) : null}
      <div className="flex flex-col">
        {/* El endpoint no devuelve id, asi que la clave combina fecha y texto. */}
        {(ratings || []).slice(0, 10).map((rating, indice) => (
          <div
            key={`${rating.createdAt}-${indice}`}
            className="flex flex-col gap-1 border-b border-zinc-800/55 px-5 py-[13px] last:border-b-0"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Star className="h-3.5 w-3.5 text-[#C5A55A]" />
                {rating.stars}
                <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  {rating.origen === "chofer" ? "Chofer" : "Cliente"}
                </span>
              </span>
              <span className="text-[11px] text-zinc-500">
                {fecha(rating.createdAt)}
              </span>
            </div>
            {rating.comment ? (
              <p className="text-[13px] leading-relaxed text-zinc-400">
                {rating.comment}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </Panel>
  );

  const disciplina = (
    <Panel
      title="Disciplina"
      subtitle="Reportes de conducta y sanciones"
      flush
      action={
        <StatusBadge tone={sancionesVigentes.length > 0 ? "red" : "green"}>
          {sancionesVigentes.length > 0
            ? `${sancionesVigentes.length} ${sancionesVigentes.length === 1 ? "sanción vigente" : "sanciones vigentes"}`
            : "Sin sanciones"}
        </StatusBadge>
      }
    >
      {(dossier?.reports ?? []).length === 0 &&
      (dossier?.sanctions ?? []).length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-zinc-500">
          No hay reportes ni sanciones en el expediente.
        </p>
      ) : (
        <div className="flex flex-col">
          {(dossier?.sanctions ?? []).map((sancion) => (
            <div
              key={sancion.id}
              className="flex items-center justify-between gap-3 border-b border-zinc-800/55 px-5 py-[13px] last:border-b-0"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Scale className="mt-0.5 h-[15px] w-[15px] shrink-0 text-[#8B7635]" />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-semibold text-white">
                    {SANCION_LABEL[sancion.type] ?? sancion.type}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {sancion.reason} &middot;{" "}
                    {fecha(sancion.startsAt) ?? "Sin fecha"}
                    {sancion.endsAt ? ` al ${fecha(sancion.endsAt)}` : ""}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {Number(sancion.fineAmount) > 0 ? (
                  <span className="text-[13px] font-semibold tabular-nums text-red-400">
                    {formatCurrency(sancion.fineAmount)}
                  </span>
                ) : null}
                <StatusBadge tone={SANCION_TONE[sancion.status] ?? "zinc"}>
                  {SANCION_ESTADO[sancion.status] ?? sancion.status}
                </StatusBadge>
              </div>
            </div>
          ))}

          {(dossier?.reports ?? []).map((reporte) => (
            <div
              key={reporte.id}
              className="flex items-center justify-between gap-3 border-b border-zinc-800/55 px-5 py-[13px] last:border-b-0"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold text-white">{reporte.category}</span>
                <span className="text-[11px] text-zinc-500">{reporte.description}</span>
              </div>
              <StatusBadge tone="zinc">{reporte.status}</StatusBadge>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );

  const reputacion =
    dossier && dossier.ratings.length > 0 ? (
      <Panel title="Reputación" subtitle="Promedios por dirección">
        <div className="flex flex-col">
          {dossier.ratings.map((rating) => (
            <Dato
              key={rating.direction}
              label={DIRECCION_RATING[rating.direction] ?? rating.direction}
              value={`${rating.average.toFixed(1)} (${rating.count})`}
            />
          ))}
        </div>
      </Panel>
    ) : null;

  const cartera = (
    <Panel
      title="Cartera"
      subtitle="Deudas y abonos"
      flush
      action={
        <Link
          href={`/admin/dinero/${employee.id}`}
          className="text-[11px] font-bold uppercase tracking-wider text-[#C5A55A] transition-colors hover:text-[#E8D5A3]"
        >
          Ver su dinero
        </Link>
      }
    >
      <ErpTable>
        <thead>
          <tr>
            <Th>Concepto</Th>
            <Th>Creada</Th>
            <Th numeric>Monto</Th>
            <Th numeric>Abonado</Th>
            <Th numeric>Saldo</Th>
          </tr>
        </thead>
        <tbody>
          {debts.length === 0 ? (
            <tr>
              <Td colSpan={5} className="py-8 text-center text-zinc-500">
                Esta modelo no tiene deudas registradas.
              </Td>
            </tr>
          ) : (
            debts.map((debt) => (
              <tr key={debt.id}>
                <Td>{debt.description}</Td>
                <Td className="text-zinc-500">{fecha(debt.createdAt)}</Td>
                <Td numeric>{formatCurrency(debt.amount)}</Td>
                <Td numeric className="text-zinc-500">
                  {debt.paidAmount > 0 ? formatCurrency(debt.paidAmount) : <Empty />}
                </Td>
                <Td numeric>
                  {debt.remainingAmount > 0 ? (
                    <span className="font-semibold text-red-400">
                      {formatCurrency(debt.remainingAmount)}
                    </span>
                  ) : (
                    <Empty />
                  )}
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </ErpTable>
    </Panel>
  );

  const perfilDeCatalogo = (
    <Panel title="Perfil de catálogo">
      <div className="flex flex-col">
        <Dato label="Nombre artístico" value={employee.nombreArtistico} />
        <Dato label="Dirección en el catálogo" value={employee.slugCatalogo} />
        <Dato label="Fotos públicas" value={String(fotosPublicas)} />
        <Dato label="Fotos exclusivas" value={String(fotosExclusivas)} />
        {employee.pendingWeeklyPhotosCount ? (
          <Dato label="Fotos por revisar" value={String(employee.pendingWeeklyPhotosCount)} />
        ) : null}
        <Dato label="Puede agendar" value={employee.canScheduleNext ? "Sí" : "No"} />
      </div>
      {employee.descripcion ? (
        <>
          <div className="h-px bg-zinc-800" />
          <NotaTruncada
            texto={employee.descripcion}
            className="text-[13px] leading-relaxed text-zinc-400"
          />
        </>
      ) : null}
    </Panel>
  );

  const contenidoSemanal = contenido ? (
    <Panel
      title="Contenido semanal"
      action={<StatusBadge tone={contenido.tone}>{contenido.label}</StatusBadge>}
    >
      <p className="text-[13px] leading-relaxed text-zinc-400">
        {employee.pendingWeeklyPhotosCount
          ? `Tiene ${employee.pendingWeeklyPhotosCount} foto(s) esperando revisión.`
          : "No hay entregas pendientes de revisar."}
      </p>
      <Link
        href="/admin/fotos"
        className="w-fit text-[11px] font-bold uppercase tracking-wider text-[#C5A55A] transition-colors hover:text-[#E8D5A3]"
      >
        Ir a fotos y contenido
      </Link>
    </Panel>
  ) : null;

  const operacion = (
    <Panel title="Operación" subtitle="Estado en vivo">
      <div className="flex flex-col">
        <Dato label="Estado" value={estado.label} />
        {/* El correo es el usuario con el que la modelo entra; solo lo ve el admin. */}
        {esAdmin ? (
          <Dato
            label="Correo de acceso"
            value={employee.usuario?.email ?? "Sin usuario"}
          />
        ) : null}
        {employee.estimatedAvailableAt ? (
          <Dato
            label="Disponible estimada"
            value={fecha(employee.estimatedAvailableAt) ?? "-"}
          />
        ) : null}
        <Dato
          label="Última ubicación"
          value={fecha(employee.ultimaUbicacionAt) ?? "Sin registro"}
        />
        <Dato
          label="Ubicación por Telegram"
          value={textoTelegram(employee.ubicacionTelegram)}
        />
        {esAdmin &&
        employee.ubicacionTelegram &&
        employee.ubicacionTelegram.estado !== "sin_vincular" ? (
          <div className="pt-3">
            <DesvincularTelegram empleadaId={employee.id} />
          </div>
        ) : null}
      </div>
    </Panel>
  );

  const galeria = (
    <GaleriaFotos
      empleadaId={employee.id}
      nombre={employee.nombreArtistico}
      galeriaInicialPublica={employee.empleadaFotos ?? []}
      galeriaInicialExclusiva={employee.fotosExclusivas ?? []}
    />
  );

  const dosColumnas = (izquierda: React.ReactNode, derecha: React.ReactNode) => (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">{izquierda}</div>
      <div className="flex min-w-0 flex-col gap-6">{derecha}</div>
    </div>
  );

  const pestanas: Pestana[] = historial
    ? [
        {
          id: "resumen",
          label: "Resumen",
          contenido: (
            <>
              <ResumenDeLaModelo historial={historial} />
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <SerieMensual
                  titulo="Servicios por mes"
                  subtitulo="Últimos 12 meses"
                  datos={historial.porMes}
                  barras={[
                    { clave: "finalizados", nombre: "completados", color: ORO },
                    { clave: "cancelados", nombre: "cancelados", color: ROJO },
                  ]}
                />
                <SerieMensual
                  titulo="Ingreso por mes"
                  subtitulo="Lo que cobraron sus servicios completados"
                  datos={historial.porMes}
                  barras={[{ clave: "ingreso", nombre: "ingreso", color: ORO }]}
                  esDinero
                />
              </div>
            </>
          ),
        },
        {
          id: "servicios",
          label: "Servicios",
          cuenta: historial.resumen.serviciosTotales,
          contenido: (
            <ServiciosDeLaModelo
              servicios={historial.servicios}
              total={historial.resumen.serviciosTotales}
            />
          ),
        },
        {
          id: "personas",
          label: "Con quién trabaja",
          contenido: <Relaciones historial={historial} />,
        },
        {
          id: "conducta",
          label: "Conducta",
          alerta: sancionesVigentes.length > 0 || historial.resumen.reportesAbiertos > 0,
          contenido: dosColumnas(
            <>
              {disciplina}
              {reputacion}
            </>,
            opiniones,
          ),
        },
        {
          id: "dinero",
          label: "Dinero",
          alerta: deudaAbierta > 0,
          contenido: (
            <>
              {kpis}
              {cartera}
            </>
          ),
        },
        {
          id: "jornada",
          label: "Jornada",
          contenido: dosColumnas(
            <PanelDeJornada jornada={historial.bitacora.jornada} />,
            <>
              {operacion}
              <PanelDeUbicaciones ubicaciones={historial.bitacora.ubicaciones} />
            </>,
          ),
        },
        {
          id: "perfil",
          label: "Perfil",
          contenido: (
            <>
              {dosColumnas(
                <>
                  {perfilDeCatalogo}
                  {contenidoSemanal}
                </>,
                <PanelDeCambios cambios={historial.bitacora.cambios} />,
              )}
              {galeria}
            </>
          ),
        },
        {
          id: "historial",
          label: "Historial",
          cuenta: historial.eventos.length,
          contenido: (
            <LineaDeTiempo
              eventos={historial.eventos}
              recortados={historial.eventosRecortados}
            />
          ),
        },
      ]
    : [
        { id: "resumen", label: "Resumen", contenido: kpis },
        {
          id: "conducta",
          label: "Conducta",
          alerta: sancionesVigentes.length > 0,
          contenido: dosColumnas(
            <>
              {disciplina}
              {reputacion}
            </>,
            opiniones,
          ),
        },
        { id: "dinero", label: "Dinero", contenido: cartera },
        {
          id: "perfil",
          label: "Perfil",
          contenido: (
            <>
              {dosColumnas(
                <>
                  {perfilDeCatalogo}
                  {contenidoSemanal}
                </>,
                operacion,
              )}
              {galeria}
            </>
          ),
        },
      ];

  return (
    <div className="flex flex-col gap-6">
      <BandaDeBaja
        tipo="empleada"
        id={employee.id}
        nombre={employee.nombreArtistico}
        dadoDeBajaAt={employee.usuario?.dadoDeBajaAt}
        dadoDeBajaMotivo={employee.usuario?.dadoDeBajaMotivo}
        esAdmin={esAdmin}
      />
      {/* Cabecera con foto, identidad, estado y las senales: lo unico fijo. */}
      <section className="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-black/40 p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-5">
            <div className="relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-[18px] border border-[#C5A55A]/25 bg-[#C5A55A]/[0.12]">
              {employee.fotoPerfilUrl ? (
                <Image
                  src={employee.fotoPerfilUrl}
                  alt={employee.nombreArtistico}
                  fill
                  sizes="76px"
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-heading text-2xl font-semibold text-[#C5A55A]">
                  {employee.nombreArtistico.charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-heading text-[26px] font-semibold leading-none text-white">
                  {employee.nombreArtistico}
                </h1>
                <StatusBadge tone={estado.tone} dot={estado.tone === "green"}>
                  {estado.label}
                </StatusBadge>
                <StatusBadge tone={employee.catalogoActivo ? "gold" : "red"}>
                  {employee.catalogoActivo ? "Catálogo activo" : "Fuera de catálogo"}
                </StatusBadge>
              </div>
              <span className="text-xs text-zinc-500">
                {employee.nombreReal} &middot; @{employee.slugCatalogo}
                {historial
                  ? ` · ${antiguedad(historial.empleada.diasEnLaEmpresa)} en la empresa`
                  : employee.createdAt
                    ? ` · vinculada el ${fecha(employee.createdAt)}`
                    : ""}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/dinero/${employee.id}?start=${startDate}&end=${endDate}&seccion=servicios`}
              className="rounded-xl border border-[#C5A55A]/30 bg-[#C5A55A]/[0.08] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.05em] text-[#C5A55A] transition-colors hover:bg-[#C5A55A]/20"
            >
              Ver liquidación
            </Link>
            <Link
              href="/admin/modelos"
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.05em] text-zinc-300 transition-colors hover:text-white"
            >
              Volver
            </Link>
          </div>
        </div>

        {historial ? <Senales senales={senalesDeLaModelo(historial)} /> : null}
      </section>

      <Pestanas pestanas={pestanas} etiqueta="Secciones del expediente" />
    </div>
  );
}

const ESTADO_TELEGRAM: Record<string, string> = {
  sin_vincular: "Sin conectar",
  bloqueado: "Bot bloqueado",
  compartiendo: "Compartiendo",
  sin_compartir: "Conectado, sin compartir",
};

function textoTelegram(t: Employee["ubicacionTelegram"]): string {
  if (!t) return "Sin dato";
  if (!t.disponible && t.estado === "sin_vincular") return "No disponible";
  return ESTADO_TELEGRAM[t.estado] ?? "Sin dato";
}

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/50 py-[9px] last:border-b-0">
      <span className="text-xs text-zinc-500">{label}</span>
      <span className="text-[13px] font-semibold tabular-nums text-zinc-200">
        {value}
      </span>
    </div>
  );
}
