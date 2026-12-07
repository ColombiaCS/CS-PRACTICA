"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, HandCoins, Receipt, Wallet } from "lucide-react";

import {
  Empty,
  ErpPageHeader,
  KpiCard,
  KpiGrid,
  Panel,
  ENLACE_ESTIRADO,
  PersonCell,
  StatusBadge,
  type BadgeTone,
} from "@/components/erp/primitives";
import ListaDePersonas, {
  type ColumnaDePersona,
  type PieExtra,
} from "@/components/erp/lista-de-personas";
import SelectorDeSemana from "@/components/erp/selector-de-semana";
import DineroChoferes from "@/components/erp/dinero-choferes";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/calculations";
import {
  SIN_JEFE,
  equiposDe,
  nombreDeEquipo,
  totalesDelListado,
  type EquipoDeDinero,
} from "@/lib/dinero-totales";
import { rutasDeDinero, type PestanaDeDinero } from "@/lib/rutas-de-dinero";
import type {
  DriversMoneyOverview,
  MoneyOverviewRow,
} from "@/components/erp/dinero/types";

type Filtro = "todas" | "por_pagar" | "deben" | "sin_liquidar";

const FILTROS: { id: Filtro; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "por_pagar", label: "Con saldo a favor" },
  { id: "deben", label: "Deben dinero" },
  { id: "sin_liquidar", label: "Sin liquidar" },
];

/** Como se lee el saldo de una fila, con su color. */
function estadoDelSaldo(fila: MoneyOverviewRow): {
  label: string;
  tone: BadgeTone;
} {
  if (fila.settlementStatus === "confirmed") {
    return { label: "Liquidada", tone: "green" };
  }
  if (fila.balance < 0) return { label: "Debe", tone: "red" };
  if (fila.balance > 0) return { label: "Por pagar", tone: "amber" };
  return { label: "Al día", tone: "zinc" };
}

/** Bajo el nombre: el nombre legal y cuantos servicios hizo en la semana. */
function metaDePersona(fila: MoneyOverviewRow): string | undefined {
  const servicios = fila.servicesCount
    ? `${fila.servicesCount} ${fila.servicesCount === 1 ? "servicio" : "servicios"}`
    : null;
  return [fila.realName, servicios].filter(Boolean).join(" - ") || undefined;
}

/** Cifras de la cuenta que van bajo el nombre; el abono solo si lo hay. */
function detalleDeLaFila(
  fila: MoneyOverviewRow,
): Array<{ etiqueta: string; valor: string }> {
  return [
    { etiqueta: "Generado", valor: formatCurrency(fila.totalCollected) },
    { etiqueta: "Su ganancia", valor: formatCurrency(fila.employeeGrossPay) },
    { etiqueta: "Compensado", valor: formatCurrency(fila.cashOffset) },
    ...(fila.debtOffset
      ? [{ etiqueta: "Abono a deuda", valor: formatCurrency(fila.debtOffset) }]
      : []),
  ];
}

/** Barra de avance del cierre: cuantas liquidaciones van de las que hay. */
function AvanceDelCierre({ hechas, total }: { hechas: number; total: number }) {
  const porcentaje = total ? Math.round((hechas / total) * 100) : 0;
  return (
    <div className="mt-1">
      <div
        role="progressbar"
        aria-label="Avance del cierre"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={hechas}
        className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800"
      >
        <div
          className="h-full rounded-full bg-[#C5A55A]"
          style={{ width: `${porcentaje}%` }}
        />
      </div>
    </div>
  );
}

const ETIQUETA_DE_PESTANA: Record<PestanaDeDinero, string> = {
  empleadas: "Empleadas",
  choferes: "Choferes",
  equipos: "Equipos",
};

export default function DineroListado({
  pestana = "empleadas",
  filas,
  choferes = null,
  startDate,
  endDate,
  esAdmin,
  soloLectura = false,
  rutaBase = "/admin",
  jefeInicial = "",
  puedeVerChoferes = true,
}: {
  pestana?: PestanaDeDinero;
  filas: MoneyOverviewRow[];
  /** Corte de choferes; solo se pide cuando la pestana activa es Choferes. */
  choferes?: DriversMoneyOverview | null;
  startDate: string;
  endDate: string;
  esAdmin: boolean;
  /** Perfil de auditor: el listado no escribe. */
  soloLectura?: boolean;
  /** Area que lo muestra: decide a donde llevan sus enlaces. */
  rutaBase?: string;
  /** Equipo con el que abre la lista de empleadas (viene de la pestana Equipos). */
  jefeInicial?: string;
  /** Un jefe no ve el dinero de choferes: el backend lo limita a admin y auditor. */
  puedeVerChoferes?: boolean;
}) {
  const rutas = rutasDeDinero(rutaBase);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busqueda, setBusqueda] = useState("");
  const [jefe, setJefe] = useState(jefeInicial);

  const equipos = useMemo(() => equiposDe(filas), [filas]);
  const totales = useMemo(() => totalesDelListado(filas), [filas]);

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return filas.filter((fila) => {
      if (jefe) {
        const delEquipo = fila.jefes.length
          ? fila.jefes.some((item) => item.id === jefe)
          : jefe === SIN_JEFE;
        if (!delEquipo) return false;
      }
      if (filtro === "por_pagar" && fila.balance <= 0) return false;
      /*
       * Por el saldo, igual que la etiqueta "Debe" de la fila: mirar solo la
       * deuda dejaba fuera a quien tenia efectivo de la casa sin entregar.
       */
      if (filtro === "deben" && fila.balance >= 0) return false;
      if (filtro === "sin_liquidar" && fila.settlementStatus !== "preview") {
        return false;
      }
      if (!texto) return true;
      return `${fila.employeeName} ${fila.realName ?? ""}`
        .toLowerCase()
        .includes(texto);
    });
  }, [filas, filtro, busqueda, jefe]);

  const totalesVisibles = useMemo(
    () => totalesDelListado(visibles),
    [visibles],
  );

  const hrefDeSemana = (inicio: string, fin: string) =>
    rutas.dinero(inicio, fin, { pestana, jefe: jefe || undefined });

  const pestanas = (
    ["empleadas", "choferes", "equipos"] as PestanaDeDinero[]
  ).filter((id) => id !== "choferes" || puedeVerChoferes);

  /* ---------------------------------------------------------------------- */
  /* Columnas de empleadas: lo que decide primero, el detalle bajo el nombre */
  /* ---------------------------------------------------------------------- */
  /*
   * Con nueve columnas la tabla medía 1227 px contra 1074 de contenedor a
   * 1400 px y el saldo quedaba tras el scroll. Generado, ganancia, compensado
   * y abono a deuda pasan a una linea bajo el nombre (con su total en el pie):
   * quedan cinco columnas, unos 870 px, y la tabla solo se usa desde xl.
   */
  const columnas: ColumnaDePersona<MoneyOverviewRow>[] = [
    {
      clave: "persona",
      titulo: "Persona",
      celda: (fila) => (
        <div className="flex flex-col gap-1.5">
          <PersonCell
            name={fila.employeeName}
            meta={metaDePersona(fila)}
            href={rutas.ficha(fila.employeeId, startDate, endDate)}
            stretched
          />
          <p className="flex flex-wrap gap-x-3 pl-[44px] text-[11px] text-zinc-500">
            {detalleDeLaFila(fila).map((dato) => (
              <span key={dato.etiqueta}>
                {dato.etiqueta}{" "}
                <span className="tabular-nums text-zinc-400">{dato.valor}</span>
              </span>
            ))}
          </p>
        </div>
      ),
    },
    {
      // Primero tras el nombre: es la cifra que se busca y el estado va bajo ella.
      clave: "saldo",
      titulo: "Saldo",
      numeric: true,
      celda: (fila) => {
        const estado = estadoDelSaldo(fila);
        return (
          <div className="flex flex-col items-end gap-1">
            <span
              className={cn(
                "font-semibold",
                fila.balance < 0 ? "text-red-400" : "text-white",
              )}
            >
              {formatCurrency(fila.balance)}
            </span>
            <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>
          </div>
        );
      },
      pie: formatCurrency(totalesVisibles.saldo),
    },
    {
      clave: "se-le-paga",
      titulo: "Se le paga",
      numeric: true,
      celda: (fila) => formatCurrency(fila.netEmployeePay),
      pie: formatCurrency(totalesVisibles.sePaga),
    },
    {
      /*
       * Se le paga, menos efectivo por entregar, menos deuda, igual a saldo:
       * cada cifra vive en una sola columna. El efectivo provisional va como
       * nota porque no entra en la cuenta.
       */
      clave: "efectivo",
      titulo: "Efectivo por entregar",
      numeric: true,
      celda: (fila) => (
        <>
          {fila.remainingCashDebt ? (
            <span className="text-amber-400">
              {formatCurrency(fila.remainingCashDebt)}
            </span>
          ) : (
            <Empty />
          )}
          {fila.cashProvisional ? (
            <div className="text-[10px] font-normal text-zinc-600">
              Provisional (no cuenta) {formatCurrency(fila.cashProvisional)}
            </div>
          ) : null}
        </>
      ),
      pie: formatCurrency(totalesVisibles.efectivo),
    },
    {
      clave: "deuda",
      titulo: "Deuda",
      numeric: true,
      celda: (fila) =>
        fila.debtOutstanding ? (
          <span className="text-red-400">
            {formatCurrency(fila.debtOutstanding)}
          </span>
        ) : (
          <Empty />
        ),
      pie: formatCurrency(totalesVisibles.deuda),
    },
  ];

  // Totales de lo que se movio bajo el nombre: el pie sigue cuadrando con las filas.
  const pieExtra: PieExtra[] = [
    { titulo: "Generado", valor: formatCurrency(totalesVisibles.generado) },
    { titulo: "Su ganancia", valor: formatCurrency(totalesVisibles.ganancia) },
    { titulo: "Compensado", valor: formatCurrency(totalesVisibles.compensado) },
    ...(totalesVisibles.abonoDeuda > 0
      ? [
          {
            titulo: "Abono a deuda",
            valor: formatCurrency(totalesVisibles.abonoDeuda),
          },
        ]
      : []),
  ];

  const columnasDeEquipo: ColumnaDePersona<EquipoDeDinero & { rotulo: string }>[] =
    [
      {
        clave: "jefe",
        titulo: "Jefe",
        celda: (equipo) => (
          <Link
            href={rutas.dinero(startDate, endDate, {
              pestana: "empleadas",
              jefe: equipo.jefeId,
            })}
            className={`font-semibold text-white transition-colors hover:text-[#C5A55A] ${ENLACE_ESTIRADO}`}
          >
            {equipo.rotulo}
          </Link>
        ),
      },
      {
        clave: "modelos",
        titulo: "Modelos",
        numeric: true,
        celda: (equipo) => equipo.totales.personas,
      },
      {
        clave: "generado",
        titulo: "Generado",
        numeric: true,
        celda: (equipo) => formatCurrency(equipo.totales.generado),
      },
      {
        clave: "comision",
        titulo: "Comisión de la casa",
        numeric: true,
        celda: (equipo) => formatCurrency(equipo.totales.comision),
      },
      {
        clave: "se-le-paga",
        titulo: "Se le paga",
        numeric: true,
        celda: (equipo) => formatCurrency(equipo.totales.sePaga),
      },
      {
        clave: "por-cobrar",
        titulo: "Por cobrar",
        numeric: true,
        celda: (equipo) =>
          equipo.totales.porCobrar ? (
            <span className="text-red-400">
              {formatCurrency(equipo.totales.porCobrar)}
            </span>
          ) : (
            <Empty />
          ),
      },
      {
        clave: "liquidadas",
        titulo: "Liquidadas",
        numeric: true,
        celda: (equipo) =>
          `${equipo.totales.liquidadas} de ${equipo.totales.personas}`,
      },
    ];

  const equiposRotulados = equipos.map((equipo, indice) => ({
    ...equipo,
    rotulo: nombreDeEquipo(equipo, indice),
  }));

  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Dinero del personal"
        description="Todo lo que se cobra, se paga y se debe, por persona."
        actions={
          <SelectorDeSemana
            startDate={startDate}
            endDate={endDate}
            hrefPara={hrefDeSemana}
          />
        }
      />

      <nav aria-label="Poblacion" className="flex flex-wrap gap-2">
        {pestanas.map((id) => (
          <Link
            key={id}
            href={rutas.dinero(startDate, endDate, { pestana: id })}
            aria-current={id === pestana ? "page" : undefined}
            className={
              id === pestana
                ? "rounded-xl border border-[#C5A55A]/50 bg-[#C5A55A]/10 px-4 py-2.5 text-[12px] font-semibold text-[#C5A55A]"
                : "rounded-xl border border-zinc-800 px-4 py-2.5 text-[12px] text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            }
          >
            {ETIQUETA_DE_PESTANA[id]}
          </Link>
        ))}
      </nav>

      {pestana === "choferes" && puedeVerChoferes ? (
        <DineroChoferes
          resumen={choferes}
          startDate={startDate}
          endDate={endDate}
          rutaBase={rutaBase}
        />
      ) : (
        <>
          {/* Lo importante primero: cuanto pagar, cuanto cobrar y como va el cierre. */}
          <KpiGrid columns={4}>
            <KpiCard
              label="Por pagar"
              value={formatCurrency(totales.porPagar)}
              icon={HandCoins}
              footnote={
                totales.personasPorPagar
                  ? `${totales.personasPorPagar} ${
                      totales.personasPorPagar === 1 ? "persona" : "personas"
                    } con saldo a favor`
                  : "Nadie con saldo a favor"
              }
            />
            <KpiCard
              label="Por cobrar"
              value={formatCurrency(totales.porCobrar)}
              icon={Wallet}
              footnote={
                totales.provisional
                  ? `Efectivo y deuda de la semana, después de compensar con su paga. Provisional: ${formatCurrency(
                      totales.provisional,
                    )} (no cuenta)`
                  : "Efectivo y deuda de la semana, después de compensar con su paga"
              }
            />
            <KpiCard
              label="Deuda viva"
              value={formatCurrency(totales.deuda)}
              icon={Receipt}
              footnote="Préstamos y cargos pendientes"
            />
            <KpiCard
              label="Cierre"
              value={`${totales.liquidadas} de ${totales.personas}`}
              icon={Banknote}
              footnote={
                <>
                  <span>
                    {totales.personas - totales.liquidadas
                      ? `${totales.personas - totales.liquidadas} sin liquidar`
                      : "Todo liquidado"}
                  </span>
                  <AvanceDelCierre
                    hechas={totales.liquidadas}
                    total={totales.personas}
                  />
                </>
              }
            />
          </KpiGrid>

          {pestana === "equipos" ? (
            <Panel
              title="Equipos"
              subtitle="Una persona con dos jefes cuenta en los dos equipos: la suma puede superar el total."
              flush
            >
              <ListaDePersonas
                filas={equiposRotulados}
                idDe={(equipo) => equipo.jefeId}
                columnas={columnasDeEquipo}
                tituloDelPie={`${equiposRotulados.length} equipos`}
                vacio="Sin movimientos de dinero en esta semana."
                tarjeta={(equipo) => ({
                  href: rutas.dinero(startDate, endDate, {
                    pestana: "empleadas",
                    jefe: equipo.jefeId,
                  }),
                  nombre: equipo.rotulo,
                  meta: `${equipo.totales.personas} ${
                    equipo.totales.personas === 1 ? "modelo" : "modelos"
                  }`,
                  principal: {
                    etiqueta: "Se le paga",
                    valor: formatCurrency(equipo.totales.sePaga),
                  },
                  cifras: [
                    {
                      etiqueta: "Generado",
                      valor: formatCurrency(equipo.totales.generado),
                    },
                    {
                      etiqueta: "Por cobrar",
                      valor: formatCurrency(equipo.totales.porCobrar),
                    },
                    {
                      etiqueta: "Liquidadas",
                      valor: `${equipo.totales.liquidadas} de ${equipo.totales.personas}`,
                    },
                  ],
                })}
              />
            </Panel>
          ) : (
            <Panel
              title="Empleadas"
              subtitle={
                soloLectura
                  ? "Abre a cualquiera para ver su dinero completo"
                  : "Abre a cualquiera para ver su dinero completo y operar sobre él"
              }
              flush
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label="Buscar por nombre"
                    value={busqueda}
                    onChange={(evento) => setBusqueda(evento.target.value)}
                    placeholder="Buscar por nombre"
                    className="w-full rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[12px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#C5A55A]/50 sm:w-44"
                  />

                  {equipos.length > 1 ? (
                    <select
                      aria-label="Filtrar por jefe"
                      value={jefe}
                      onChange={(evento) => setJefe(evento.target.value)}
                      className="rounded-lg border border-zinc-800 bg-black/60 px-3 py-2 text-[12px] text-zinc-300 outline-none focus:border-[#C5A55A]/50"
                    >
                      <option value="">Jefe: todos</option>
                      {equiposRotulados.map((equipo) => (
                        <option key={equipo.jefeId} value={equipo.jefeId}>
                          {equipo.rotulo}
                        </option>
                      ))}
                    </select>
                  ) : null}

                  <div className="flex flex-wrap gap-1">
                    {FILTROS.map((opcion) => (
                      <button
                        key={opcion.id}
                        type="button"
                        onClick={() => setFiltro(opcion.id)}
                        aria-pressed={filtro === opcion.id}
                        className={
                          filtro === opcion.id
                            ? "rounded-lg border border-[#C5A55A]/40 bg-[#C5A55A]/10 px-2.5 py-2 text-[11px] font-semibold text-[#C5A55A]"
                            : "rounded-lg border border-zinc-800 px-2.5 py-2 text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        }
                      >
                        {opcion.label}
                      </button>
                    ))}
                  </div>
                </div>
              }
            >
              <ListaDePersonas
                desde="xl"
                pieExtra={pieExtra}
                filas={visibles}
                idDe={(fila) => fila.employeeId}
                columnas={columnas}
                tituloDelPie={`${visibles.length} ${
                  visibles.length === 1 ? "persona" : "personas"
                }`}
                vacio={
                  filas.length
                    ? "Nadie coincide con el filtro."
                    : "Sin movimientos de dinero en esta semana."
                }
                tarjeta={(fila) => {
                  const estado = estadoDelSaldo(fila);
                  return {
                    href: rutas.ficha(fila.employeeId, startDate, endDate),
                    nombre: fila.employeeName,
                    meta: fila.realName ?? undefined,
                    estado: (
                      <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>
                    ),
                    principal: {
                      etiqueta: "Saldo",
                      valor: formatCurrency(fila.balance),
                      negativo: fila.balance < 0,
                    },
                    cifras: [
                      {
                        etiqueta: "Generado",
                        valor: formatCurrency(fila.totalCollected),
                      },
                      {
                        etiqueta: "Su ganancia",
                        valor: formatCurrency(fila.employeeGrossPay),
                      },
                      ...(fila.cashOffset
                        ? [
                            {
                              etiqueta: "Compensado",
                              valor: formatCurrency(fila.cashOffset),
                            },
                          ]
                        : []),
                      ...(fila.debtOffset
                        ? [
                            {
                              etiqueta: "Abono a deuda",
                              valor: formatCurrency(fila.debtOffset),
                            },
                          ]
                        : []),
                      {
                        etiqueta: "Se le paga",
                        valor: formatCurrency(fila.netEmployeePay),
                      },
                      {
                        etiqueta: "Efectivo por entregar",
                        valor: formatCurrency(fila.remainingCashDebt),
                      },
                      {
                        etiqueta: "Deuda",
                        valor: formatCurrency(fila.debtOutstanding),
                      },
                      ...(fila.cashProvisional
                        ? [
                            {
                              etiqueta: "Provisional (no cuenta)",
                              valor: formatCurrency(fila.cashProvisional),
                            },
                          ]
                        : []),
                    ],
                  };
                }}
              />
            </Panel>
          )}
        </>
      )}

      {soloLectura ? (
        <p className="text-[12px] text-zinc-500">
          Vista de solo lectura: puedes consultar cortes, deudas y efectivo,
          pero no modificarlos.
        </p>
      ) : !esAdmin ? (
        <p className="text-[12px] text-zinc-500">
          Como jefe ves a tu equipo y puedes registrar movimientos, pero
          deshacerlos y liquidar la semana los reserva el administrador.
        </p>
      ) : null}
    </div>
  );
}
