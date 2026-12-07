import { Car, CreditCard, Route, TrendingUp } from "lucide-react";

import {
  Empty,
  KpiCard,
  KpiGrid,
  Panel,
  PersonCell,
  StatusBadge,
  type BadgeTone,
} from "@/components/erp/primitives";
import ListaDePersonas, {
  type ColumnaDePersona,
} from "@/components/erp/lista-de-personas";
import { formatCurrency } from "@/lib/calculations";
import { rutasDeDinero } from "@/lib/rutas-de-dinero";
import type {
  DriverMoneyRow,
  DriversMoneyOverview,
} from "@/components/erp/dinero/types";

export function estadoDeCorteDeChofer(estado: DriverMoneyRow["status"]): {
  label: string;
  tone: BadgeTone;
} {
  if (estado === "paid") return { label: "Pagado", tone: "green" };
  return { label: "Por pagar", tone: "amber" };
}

/**
 * Pestana Choferes del dinero del personal.
 *
 * Cada fila viene agregada del servidor (`driver-settlements/overview`): el
 * cliente ya no agrupa trayectos ni suma importes. Las cifras de la fila son
 * las del reporte del chofer, asi que lista y ficha no discrepan.
 */
export default function DineroChoferes({
  resumen,
  startDate,
  endDate,
  rutaBase = "/admin",
}: {
  /** `null` cuando la fuente no respondio: se avisa en vez de pintar ceros. */
  resumen: DriversMoneyOverview | null;
  startDate: string;
  endDate: string;
  rutaBase?: string;
}) {
  const rutas = rutasDeDinero(rutaBase);

  if (!resumen) {
    return (
      <Panel title="Choferes">
        <p className="text-[13px] text-zinc-500">
          No se pudo leer el corte de choferes. Vuelve a intentarlo en un
          momento.
        </p>
      </Panel>
    );
  }

  const { drivers, totals } = resumen;
  const columnas: ColumnaDePersona<DriverMoneyRow>[] = [
    {
      clave: "chofer",
      titulo: "Chofer",
      celda: (fila) => (
        <PersonCell
          name={fila.driverName}
          meta="Transporte interno"
          href={rutas.chofer(fila.driverId, startDate, endDate)}
          stretched
        />
      ),
    },
    {
      clave: "ida",
      titulo: "Ida",
      numeric: true,
      celda: (fila) => fila.outboundCount || <Empty />,
    },
    {
      clave: "regreso",
      titulo: "Regreso",
      numeric: true,
      celda: (fila) => fila.returnCount || <Empty />,
    },
    {
      clave: "viajes",
      titulo: "Viajes",
      numeric: true,
      celda: (fila) => fila.tripsCount,
      pie: totals.tripsCount,
    },
    {
      clave: "multas",
      titulo: "Multas",
      numeric: true,
      celda: (fila) =>
        fila.finesTotal ? (
          <span className="text-red-400">{formatCurrency(fila.finesTotal)}</span>
        ) : (
          <Empty />
        ),
      pie: formatCurrency(totals.finesTotal),
    },
    {
      clave: "se-le-paga",
      titulo: "Se le paga",
      numeric: true,
      celda: (fila) => (
        <span className="font-semibold text-white">
          {formatCurrency(fila.totalPay)}
        </span>
      ),
      pie: formatCurrency(totals.totalPay),
    },
    {
      clave: "estado",
      titulo: "Estado",
      celda: (fila) => {
        const estado = estadoDeCorteDeChofer(fila.status);
        return <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>;
      },
    },
  ];

  return (
    <>
      <KpiGrid columns={4}>
        <KpiCard
          label="Por pagar"
          value={formatCurrency(totals.pendingPay)}
          icon={CreditCard}
          footnote={
            totals.driversCount - totals.paidCount
              ? `${totals.driversCount - totals.paidCount} cortes sin pagar`
              : "Todos los cortes están pagados"
          }
        />
        <KpiCard
          label="Se les paga en total"
          value={formatCurrency(totals.totalPay)}
          icon={TrendingUp}
          footnote="Viajes de la semana menos multas"
        />
        <KpiCard
          label="Viajes"
          value={totals.tripsCount}
          icon={Car}
          footnote="Solo transporte interno finalizado"
        />
        <KpiCard
          label="Cierre"
          value={`${totals.paidCount} de ${totals.driversCount}`}
          icon={Route}
          footnote="Choferes con el corte pagado"
        />
      </KpiGrid>

      <Panel
        title="Choferes"
        subtitle="Viajes con proveedor interno y estado finalizado"
        flush
      >
        <ListaDePersonas
          filas={drivers}
          idDe={(fila) => fila.driverId}
          columnas={columnas}
          tituloDelPie={`${drivers.length} ${
            drivers.length === 1 ? "chofer" : "choferes"
          }`}
          vacio="No hay trayectos internos finalizados en este periodo."
          tarjeta={(fila) => {
            const estado = estadoDeCorteDeChofer(fila.status);
            return {
              href: rutas.chofer(fila.driverId, startDate, endDate),
              nombre: fila.driverName,
              meta: "Transporte interno",
              estado: <StatusBadge tone={estado.tone}>{estado.label}</StatusBadge>,
              principal: {
                etiqueta: "Se le paga",
                valor: formatCurrency(fila.totalPay),
              },
              cifras: [
                { etiqueta: "Viajes de ida", valor: fila.outboundCount },
                { etiqueta: "Viajes de regreso", valor: fila.returnCount },
                {
                  etiqueta: "Multas",
                  valor: formatCurrency(fila.finesTotal),
                },
              ],
            };
          }}
        />
      </Panel>
    </>
  );
}
