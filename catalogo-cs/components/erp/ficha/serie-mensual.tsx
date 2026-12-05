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

/*
 * Una grafica de barras por mes, comun a las fichas. Con dos series se apilan
 * (lo bueno en dorado, lo que se cayo en rojo apagado): la pregunta es cuanto
 * hubo y cuanto se perdio en el mismo mes. El dinero va siempre en su propia
 * grafica porque es otra escala.
 */
const REJILLA = "#27272a";
const TINTA_SUAVE = "#71717a";
export const ORO = "#C5A55A";
export const ROJO = "#7f1d1d";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const mesCorto = (mes: string) => MESES[Number(mes.slice(5)) - 1] ?? mes;

const moneda = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0,
});

type Barra = { clave: string; nombre: string; color: string };

function Etiqueta({
  active,
  payload,
  label,
  esDinero,
}: {
  active?: boolean;
  payload?: { name: string; value: number; dataKey: string }[];
  label?: string;
  esDinero: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-zinc-800 bg-black px-3 py-2 shadow-lg">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8B7635]">
        {label ? `${mesCorto(label)} ${label.slice(0, 4)}` : ""}
      </p>
      {payload.map((fila) => (
        <p key={fila.dataKey} className="mt-0.5 text-[13px] tabular-nums text-white">
          {esDinero ? moneda.format(fila.value) : `${fila.value} ${fila.name}`}
        </p>
      ))}
    </div>
  );
}

export default function SerieMensual<T extends { mes: string }>({
  titulo,
  subtitulo,
  datos,
  barras,
  esDinero = false,
}: {
  titulo: string;
  subtitulo?: string;
  datos: T[];
  barras: Barra[];
  esDinero?: boolean;
}) {
  const eje = {
    tick: { fill: TINTA_SUAVE, fontSize: 11 },
    axisLine: false,
    tickLine: false,
  } as const;

  return (
    <Panel title={titulo} subtitle={subtitulo}>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={REJILLA} vertical={false} />
            <XAxis dataKey="mes" tickFormatter={mesCorto} {...eje} />
            <YAxis
              width={esDinero ? 64 : 28}
              allowDecimals={false}
              tickFormatter={esDinero ? (v: number) => moneda.format(v) : undefined}
              {...eje}
            />
            <Tooltip cursor={{ fill: "#18181b" }} content={<Etiqueta esDinero={esDinero} />} />
            {barras.map((barra, indice) => (
              <Bar
                key={barra.clave}
                dataKey={barra.clave}
                name={barra.nombre}
                stackId="serie"
                fill={barra.color}
                radius={indice === barras.length - 1 ? [4, 4, 0, 0] : undefined}
                maxBarSize={26}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {barras.length > 1 ? (
        <div className="flex gap-4 text-[11px] text-zinc-500">
          {barras.map((barra) => (
            <span key={barra.clave} className="flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-sm" style={{ background: barra.color }} />
              <span className="first-letter:uppercase">{barra.nombre}</span>
            </span>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
