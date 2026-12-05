"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Panel } from "@/components/erp/primitives";
import type { EmployeeHistory } from "@/lib/types";

/*
 * Completados en dorado y cancelados en rojo apagado, apilados: la pregunta es
 * cuantos pidieron y cuantos se cayeron en el mismo mes, y apilados se leen
 * como una sola barra que se parte. El ingreso va en otra grafica porque es
 * otra escala.
 */
const ORO = "#C5A55A";
const ROJO = "#7f1d1d";
const REJILLA = "#27272a";
const TINTA_SUAVE = "#71717a";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const mesCorto = (mes: string) => MESES[Number(mes.slice(5)) - 1] ?? mes;

const moneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0,
});

function Etiqueta({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; dataKey: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-zinc-800 bg-black px-3 py-2 shadow-lg">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        {label ? mesCorto(label) : ""} {label?.slice(0, 4)}
      </p>
      {payload.map((fila) => (
        <p key={fila.dataKey} className="mt-0.5 text-[13px] tabular-nums text-white">
          {fila.dataKey === "ingreso"
            ? moneda.format(fila.value)
            : `${fila.value} ${fila.name}`}
        </p>
      ))}
    </div>
  );
}

export default function ActividadPorMes({
  porMes,
}: {
  porMes: EmployeeHistory["porMes"];
}) {
  const eje = {
    tick: { fill: TINTA_SUAVE, fontSize: 11 },
    axisLine: false,
    tickLine: false,
  } as const;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="Servicios por mes" subtitle="Completados y cancelados, últimos 12 meses">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={porMes} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey="mes" tickFormatter={mesCorto} {...eje} />
              <YAxis width={28} allowDecimals={false} {...eje} />
              <Tooltip cursor={{ fill: "#18181b" }} content={<Etiqueta />} />
              <Bar dataKey="finalizados" name="completados" stackId="s" fill={ORO} maxBarSize={26} />
              <Bar dataKey="cancelados" name="cancelados" stackId="s" fill={ROJO} radius={[4, 4, 0, 0]} maxBarSize={26} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex gap-4 text-[11px] text-zinc-500">
          <span className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: ORO }} /> Completados
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: ROJO }} /> Cancelados
          </span>
        </div>
      </Panel>

      <Panel title="Ingreso por mes" subtitle="Lo que cobraron sus servicios completados">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={porMes} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={REJILLA} vertical={false} />
              <XAxis dataKey="mes" tickFormatter={mesCorto} {...eje} />
              <YAxis width={64} tickFormatter={(v: number) => moneda.format(v)} {...eje} />
              <Tooltip cursor={{ fill: "#18181b" }} content={<Etiqueta />} />
              <Bar dataKey="ingreso" name="ingreso" fill={ORO} radius={[4, 4, 0, 0]} maxBarSize={26} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>
  );
}
