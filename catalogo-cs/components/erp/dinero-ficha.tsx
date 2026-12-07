"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  Banknote,
  CalendarDays,
  HandCoins,
  TrendingUp,
  XCircle,
} from "lucide-react";

import { esFallo } from "@/lib/fallo-de-accion";
import {
  ErpPageHeader,
  KpiCard,
  KpiGrid,
  Panel,
  StatusBadge,
} from "@/components/erp/primitives";
import CuentaLineal, { type FilaLineal } from "@/components/erp/cuenta-lineal";
import SelectorDeSemana from "@/components/erp/selector-de-semana";
import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import AjusteManual from "@/components/erp/ajuste-manual";
import ComprobantesTransferencia from "@/components/erp/comprobantes-transferencia";
import ConciliacionOficinaEmpleada from "@/components/erp/conciliacion-oficina-empleada";
import DeudaEnElCorte from "@/components/liquidations/deuda-en-el-corte";
import CorteSimulacion from "@/components/liquidations/corte-simulacion";
import CutComparison from "@/components/liquidations/cut-comparison";
import TendenciaChart from "@/components/erp/dinero/tendencia-chart";
import PanelEfectivo from "@/components/erp/dinero/panel-efectivo";
import PanelDeudas from "@/components/erp/dinero/panel-deudas";
import { cn } from "@/lib/utils";
import {
  rutasDeDinero,
  type SeccionDeFicha,
} from "@/lib/rutas-de-dinero";
import { formatCurrency, formatDate } from "@/lib/calculations";
import { formatearRangoDeFechas } from "@/lib/locale";
import {
  crearAjuste,
  deshacerLiquidacion,
  marcarComoPagada,
} from "@/app/admin/dinero/actions";
import type { EvidenceItem } from "@/lib/types";
import type {
  EmployeeMoneyDetail,
  FilaDeCuenta,
} from "@/components/erp/dinero/types";

/** Fila etiqueta-valor de los bloques que no son una suma. */
function Fila({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-800/55 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <span className="text-[13px] text-zinc-400">{label}</span>
        {hint ? (
          <p className="text-[11px] leading-tight text-zinc-600">{hint}</p>
        ) : null}
      </div>
      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-zinc-100">
        {value}
      </span>
    </div>
  );
}

/** Variacion contra el periodo anterior, para el pie de un indicador. */
function Delta({ valor, sufijo }: { valor: number | null; sufijo?: string }) {
  if (valor === null) {
    return <span className="text-zinc-600">Sin semana anterior</span>;
  }
  const positivo = valor >= 0;
  return (
    <span className={positivo ? "text-green-400" : "text-red-400"}>
      {positivo ? "+" : ""}
      {valor}% {sufijo ?? "vs. semana anterior"}
    </span>
  );
}

const SECCIONES: { id: SeccionDeFicha; label: string }[] = [
  { id: "cuenta", label: "Cuenta" },
  { id: "servicios", label: "Servicios" },
  { id: "efectivo", label: "Efectivo" },
  { id: "deudas", label: "Deudas" },
  { id: "rendimiento", label: "Rendimiento" },
];

/** El servidor manda siempre `+` o `-` en las filas; el `=` es el subtotal. */
function aFilasLineales(
  filas: FilaDeCuenta[],
  extra: Record<string, Partial<FilaLineal>> = {},
): FilaLineal[] {
  return filas
    .filter((fila): fila is FilaDeCuenta & { signo: "+" | "-" } => fila.signo !== "=")
    .map((fila) => ({ ...fila, ...extra[fila.clave] }));
}

export default function DineroFicha({
  detalle,
  startDate,
  endDate,
  esAdmin,
  soloLectura = false,
  rutaBase = "/admin",
  seccionInicial = "cuenta",
  comprobantes = [],
}: {
  detalle: EmployeeMoneyDetail;
  startDate: string;
  endDate: string;
  esAdmin: boolean;
  /** Perfil de auditor: se ocultan liquidar, deshacer, registrar y abonar. */
  soloLectura?: boolean;
  /** Area que lo muestra: decide a donde llevan sus enlaces. */
  rutaBase?: string;
  seccionInicial?: SeccionDeFicha;
  /** Comprobantes de transferencia de sus servicios; el auditor no los recibe. */
  comprobantes?: EvidenceItem[];
}) {
  const [pendiente, iniciar] = useTransition();
  const [confirmandoDeshacer, setConfirmandoDeshacer] = useState(false);
  const [seccion, setSeccion] = useState<SeccionDeFicha>(seccionInicial);
  // Parte de su paga que va a la deuda; la misma regla que la hoja de corte.
  const [porcentajeADeuda, setPorcentajeADeuda] = useState(0);
  const rutas = rutasDeDinero(rutaBase);

  const {
    employee,
    finalCut,
    weeklySettlement,
    performance,
    paymentMix,
    comparison,
    trend,
    balance,
    cuenta,
  } = detalle;

  const liquidada = weeklySettlement.status === "confirmed";
  const puedeEditar = esAdmin && !soloLectura;
  const abrir = (destino: SeccionDeFicha) => () => setSeccion(destino);

  const capturas = comprobantes.map((evidencia) => ({
    id: evidencia.id,
    url: evidencia.url,
    estado: evidencia.status,
    monto: evidencia.amount,
    createdAt: evidencia.createdAt,
    servicioId: evidencia.serviceId,
    clienteNombre: evidencia.clientName,
    observaciones: evidencia.observations,
  }));

  function liquidar() {
    iniciar(async () => {
      try {
        const resultado = await marcarComoPagada(
          employee.id,
          startDate,
          endDate,
          porcentajeADeuda,
        );
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        toast.success(`${employee.name} queda marcada como pagada`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo liquidar",
        );
      }
    });
  }

  async function ajustar(importe: number, motivo: string) {
    const resultado = await crearAjuste(employee.id, importe, motivo);
    if (esFallo(resultado)) {
      toast.error(resultado.falloDeAccion);
      return false;
    }
    toast.success("Ajuste registrado: entra en la primera semana abierta");
    return true;
  }

  function deshacer(motivo: string) {
    iniciar(async () => {
      try {
        const resultado = await deshacerLiquidacion(
          employee.id,
          startDate,
          endDate,
          motivo,
        );
        if (esFallo(resultado)) {
          toast.error(resultado.falloDeAccion);
          return;
        }
        setConfirmandoDeshacer(false);
        toast.success("Liquidación deshecha y efectivo devuelto al saldo");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "No se pudo deshacer",
        );
      }
    });
  }

  /* ------------------------------------------------------------------------ */
  /* La cuenta: secciones A, B, C y E. La D (lo pendiente) vive junto al saldo */
  /* ------------------------------------------------------------------------ */
  const porcentajeTarjeta = detalle.commissionSettings?.cardExtraCommissionPercentage;
  const { generado, ganancia, corte, saldo } = cuenta;

  const filasGenerado = aFilasLineales(generado.filas, {
    servicios: {
      etiqueta: `Servicios (${finalCut.count})`,
      ayuda: "Base por hora, sin promociones",
      onAbrir: abrir("servicios"),
    },
  });
  const filasGanancia = aFilasLineales(ganancia.filas, {
    "parte-servicios": { ayuda: "Su porcentaje de la base por hora" },
    "comision-tarjeta": {
      ayuda:
        porcentajeTarjeta !== undefined
          ? `${porcentajeTarjeta} % sobre los extras cobrados con tarjeta`
          : undefined,
    },
  });
  const filasCorte = aFilasLineales(corte.filas, {
    "efectivo-compensado": {
      ayuda: `de ${formatCurrency(corte.efectivoExigible)} de efectivo exigible que tenía`,
      onAbrir: abrir("efectivo"),
    },
    "abono-deuda": {
      ayuda: corte.porcentajeADeuda
        ? `${corte.porcentajeADeuda} % de lo que queda de su ganancia`
        : undefined,
      onAbrir: abrir("deudas"),
    },
  });
  const filasSaldo = aFilasLineales(saldo.filas, {
    "efectivo-por-entregar": { onAbrir: abrir("efectivo") },
    "deuda-viva": { onAbrir: abrir("deudas") },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href={rutas.dinero(startDate, endDate)}
          className="inline-flex items-center gap-1.5 py-1 text-[12px] text-zinc-500 transition-colors hover:text-[#C5A55A]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver al listado
        </Link>
      </div>

      <ErpPageHeader
        title={employee.name}
        description={`Dinero de la semana del ${formatearRangoDeFechas(startDate, endDate)}`}
        actions={
          <>
            <StatusBadge tone={liquidada ? "green" : "amber"}>
              {liquidada
                ? `Liquidada${
                    weeklySettlement.confirmedAt
                      ? ` el ${formatDate(weeklySettlement.confirmedAt)}`
                      : ""
                  }`
                : "Sin liquidar"}
            </StatusBadge>
            <SelectorDeSemana
              startDate={startDate}
              endDate={endDate}
              hrefPara={(inicio, fin) =>
                rutas.ficha(employee.id, inicio, fin, seccion)
              }
            />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        {/* En movil el saldo va primero: es la decision. En escritorio, a la derecha. */}
        <aside className="flex flex-col gap-6 lg:order-2">
          <Panel
            title="Saldo"
            subtitle="Se le paga, menos la deuda y el efectivo por entregar"
          >
            <p
              className={cn(
                "font-heading text-[40px] font-semibold leading-none tabular-nums",
                balance.total < 0 ? "text-red-400" : "text-[#E8D5A3]",
              )}
            >
              {formatCurrency(balance.total)}
            </p>
            <p className="mt-2 text-[12px] text-zinc-500">
              {balance.total < 0
                ? "Saldo en contra: debe más de lo que se le paga."
                : balance.total === 0
                  ? "Cuenta saldada: no hay nada que pagar ni cobrar."
                  : "A favor de ella: esto es lo que hay que entregarle."}
            </p>

            {soloLectura && !liquidada ? null : liquidada ? (
              <DeudaEnElCorte
                employeeId={employee.id}
                disponible={
                  weeklySettlement.grossEmployeePay - weeklySettlement.cashOffset
                }
                confirmado={liquidada}
                descontado={weeklySettlement.debtOffset}
                porcentajeConfirmado={weeklySettlement.debtPercentage}
                porcentaje={porcentajeADeuda}
                onPorcentaje={setPorcentajeADeuda}
              />
            ) : balance.debtOutstanding <= 0 ? null : (
              /*
               * Sin deuda no hay nada que destinar: el desplegable quedaba
               * como un titulo con un hueco vacio debajo.
               *
               * Plegado: el deslizador y sus tres cifras ocupaban casi una
               * pantalla en movil antes de ver la cuenta, y la mayoria de las
               * semanas no se destina nada a la deuda.
               */
              <details className="mt-5 rounded-2xl border border-zinc-800 bg-black/30 px-4 py-3">
                <summary className="min-h-11 cursor-pointer text-[12px] font-semibold text-zinc-300 marker:text-[#C5A55A]">
                  Destinar parte de su paga a la deuda
                </summary>
                <DeudaEnElCorte
                  employeeId={employee.id}
                  disponible={
                    weeklySettlement.grossEmployeePay -
                    weeklySettlement.cashOffset
                  }
                  confirmado={liquidada}
                  descontado={weeklySettlement.debtOffset}
                  porcentajeConfirmado={weeklySettlement.debtPercentage}
                  porcentaje={porcentajeADeuda}
                  onPorcentaje={setPorcentajeADeuda}
                />
              </details>
            )}

            {soloLectura ? null : (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!liquidada ? (
                  <button
                    type="button"
                    onClick={liquidar}
                    disabled={pendiente || !esAdmin}
                    aria-busy={pendiente}
                    className="min-h-11 rounded-xl border border-[#C5A55A]/50 px-4 py-2 text-[12px] font-semibold text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Marcar como pagada
                  </button>
                ) : confirmandoDeshacer ? (
                  <ConfirmarConMotivo
                    pregunta="¿Por qué se deshace la liquidación?"
                    etiquetaConfirmar="Sí, deshacer"
                    pendiente={pendiente}
                    onConfirmar={deshacer}
                    onCancelar={() => setConfirmandoDeshacer(false)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmandoDeshacer(true)}
                    disabled={!esAdmin}
                    className="min-h-11 rounded-xl border border-zinc-800 px-4 py-2 text-[12px] font-semibold text-zinc-300 transition-colors hover:border-red-400/50 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Deshacer liquidación
                  </button>
                )}
              </div>
            )}
          </Panel>

          {/*
            El efectivo por entregar y la deuda ya salen en la cuenta (D) y en
            sus pestanas; aqui queda solo lo que la cuenta no cuenta: el
            efectivo provisional.
          */}
          {cuenta.pendiente.efectivoProvisional ? (
            <p className="rounded-2xl border border-zinc-800 px-4 py-3 text-[12px] text-zinc-500">
              Efectivo provisional:{" "}
              {formatCurrency(cuenta.pendiente.efectivoProvisional)}. Está
              pendiente de confirmar y no cuenta en el saldo.
            </p>
          ) : null}
        </aside>

        <div className="flex min-w-0 flex-col gap-4 lg:order-1">
          <div
            role="tablist"
            aria-label="Secciones de la ficha"
            className="flex flex-wrap gap-2"
          >
            {SECCIONES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`tab-${item.id}`}
                aria-selected={seccion === item.id}
                aria-controls={`panel-${item.id}`}
                onClick={() => setSeccion(item.id)}
                className={cn(
                  "min-h-11 rounded-xl border px-4 py-2 text-[12px] transition-colors",
                  seccion === item.id
                    ? "border-[#C5A55A]/50 bg-[#C5A55A]/10 font-semibold text-[#C5A55A]"
                    : "border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`panel-${seccion}`}
            aria-labelledby={`tab-${seccion}`}
            className="flex flex-col gap-6"
          >
            {seccion === "cuenta" ? (
              <Panel
                title="Cuenta de la semana"
                subtitle={`Del ${formatearRangoDeFechas(startDate, endDate)}, de lo que generó a lo que queda`}
              >
                <div className="flex flex-col gap-6">
                  <CuentaLineal
                    titulo="A. Lo que generó"
                    filas={filasGenerado}
                    total={{ etiqueta: "Generado", importe: generado.total }}
                    nota={
                      <>
                        Cómo se cobró: efectivo{" "}
                        {formatCurrency(generado.comoSeCobro.efectivo)},
                        transferencia{" "}
                        {formatCurrency(generado.comoSeCobro.transferencia)},
                        tarjeta {formatCurrency(generado.comoSeCobro.tarjeta)}.
                      </>
                    }
                  />

                  <CuentaLineal
                    titulo="B. Su ganancia"
                    filas={filasGanancia}
                    total={{ etiqueta: "Su ganancia", importe: ganancia.total }}
                    nota={
                      ganancia.multaNoCubierta ||
                      ganancia.diferenciaConLoLiquidado ? (
                        <>
                          {ganancia.multaNoCubierta ? (
                            <span className="block">
                              Multa no cubierta:{" "}
                              {formatCurrency(ganancia.multaNoCubierta)}. Las
                              multas superan lo generado; el exceso se muestra
                              aquí pero no se vuelve deuda por sí solo.
                            </span>
                          ) : null}
                          {ganancia.diferenciaConLoLiquidado ? (
                            <span className="block">
                              La liquidación guardada difiere de lo que dan hoy
                              los registros en{" "}
                              {formatCurrency(ganancia.diferenciaConLoLiquidado)}.
                            </span>
                          ) : null}
                        </>
                      ) : undefined
                    }
                  />

                  <CuentaLineal
                    titulo="C. El corte"
                    filas={filasCorte}
                    total={{ etiqueta: "Se le paga", importe: corte.total }}
                  />

                  <CuentaLineal
                    titulo="D. Saldo"
                    filas={filasSaldo}
                    total={{
                      etiqueta: "Saldo",
                      importe: saldo.total,
                      // El signo ya dice que es en contra; repetirlo con
                      // "a favor de la casa" mezclaba dos formas de lo mismo.
                      ayuda: saldo.total > 0 ? "A favor de ella" : undefined,
                    }}
                    nota={
                      <>
                        Para la casa: comisión{" "}
                        {formatCurrency(cuenta.paraLaCasa.comision)}
                        {cuenta.paraLaCasa.promocion
                          ? `, promoción ${formatCurrency(cuenta.paraLaCasa.promocion)}`
                          : ""}
                        , transporte neto{" "}
                        {formatCurrency(cuenta.paraLaCasa.transporteNeto)}.
                      </>
                    }
                  />
                </div>
              </Panel>
            ) : null}

            {seccion === "cuenta" && puedeEditar ? (
              <AjusteManual
                titulo="Ajustar su corte"
                subtitulo="Bonos, pagos hechos por fuera o correcciones: entran en la primera semana abierta, no reescriben una semana liquidada"
                onGuardar={ajustar}
                pendiente={pendiente}
              />
            ) : null}

            {seccion === "servicios" ? (
              <>
                {puedeEditar ? (
                  <CorteSimulacion report={detalle} isAdmin={puedeEditar} />
                ) : null}

                <CutComparison
                  report={detalle}
                  isAdmin={puedeEditar}
                  locked={liquidada}
                />

                {/*
                  Las capturas de los cobros del periodo, junto a la tabla que
                  las contabiliza: cuadrar una transferencia obligaba a salir a
                  Evidencias y emparejarla a mano por fecha y monto.
                */}
                {soloLectura ? null : (
                  <ComprobantesTransferencia
                    comprobantes={capturas}
                    subtitle={`transferencias de sus servicios del ${formatearRangoDeFechas(startDate, endDate)}`}
                    mostrarServicio
                    vacio="No se recibieron comprobantes de transferencia en este período."
                  />
                )}

                <ConciliacionOficinaEmpleada report={detalle} />
              </>
            ) : null}

            {seccion === "efectivo" ? (
              <PanelEfectivo
                employeeId={employee.id}
                obligaciones={detalle.cashObligations}
                abonos={detalle.cashPayments}
                esAdmin={esAdmin}
                soloLectura={soloLectura}
              />
            ) : null}

            {seccion === "deudas" ? (
              <PanelDeudas
                employeeId={employee.id}
                deudas={detalle.debts}
                esAdmin={esAdmin}
                soloLectura={soloLectura}
              />
            ) : null}

            {seccion === "rendimiento" ? (
              <>
                <KpiGrid columns={4}>
                  <KpiCard
                    label="Generado"
                    value={formatCurrency(finalCut.totalCollected)}
                    icon={Banknote}
                    footnote={<Delta valor={comparison.deltas.salesTotal} />}
                  />
                  <KpiCard
                    label="Su ganancia"
                    value={formatCurrency(weeklySettlement.grossEmployeePay)}
                    icon={HandCoins}
                    footnote={<Delta valor={comparison.deltas.employeeGrossPay} />}
                  />
                  <KpiCard
                    label="Servicios"
                    value={performance.servicesCount}
                    icon={CalendarDays}
                    footnote={<Delta valor={comparison.deltas.servicesCount} />}
                  />
                  <KpiCard
                    label="Ticket promedio"
                    value={formatCurrency(performance.averageTicket)}
                    icon={TrendingUp}
                    footnote="Ventas entre servicios hechos"
                  />
                </KpiGrid>

                <KpiGrid columns={3}>
                  <KpiCard
                    label="Días trabajados"
                    value={performance.daysWorked}
                    icon={CalendarDays}
                    footnote={`${performance.servicesPerActiveDay} servicios por día activo`}
                  />
                  <KpiCard
                    label="Cancelados"
                    value={performance.cancelledCount}
                    icon={XCircle}
                    footnote={`${performance.cancelRate}% de los agendados`}
                  />
                  <KpiCard
                    label="Multas"
                    value={formatCurrency(finalCut.finesTotal)}
                    icon={XCircle}
                    footnote={`${performance.finesCount ?? 0} en la semana`}
                  />
                </KpiGrid>

                <Panel
                  title="Ganancia por semana"
                  subtitle="Las últimas ocho semanas; la barra encendida es la que estás viendo"
                >
                  <TendenciaChart puntos={trend} />
                </Panel>

                <Panel
                  title="Cómo se cobró"
                  subtitle="El efectivo es justo lo que ella tiene en la mano"
                >
                  <Fila
                    label="Efectivo"
                    value={formatCurrency(paymentMix.cash)}
                    hint="De aquí sale lo que tiene que entregar"
                  />
                  <Fila
                    label="Transferencia"
                    value={formatCurrency(paymentMix.transfer)}
                  />
                  <Fila label="Tarjeta" value={formatCurrency(paymentMix.card)} />
                </Panel>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
