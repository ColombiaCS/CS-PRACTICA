"use client";

import { useState, useTransition } from "react";
import { Ban, MapPin, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { cambiarVetoDeLugar, type PresetLocation } from "@/app/admin/transport/actions";
import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { formatCurrency } from "@/lib/calculations";
import { cn } from "@/lib/utils";

export type FiltroDeLugares = "todos" | "activos" | "vetados";

/** Que lugares pasan el filtro; los vetados nunca cuentan como activos. */
export function filtrarLugares(
  lugares: PresetLocation[],
  filtro: FiltroDeLugares,
): PresetLocation[] {
  if (filtro === "vetados") return lugares.filter((lugar) => lugar.vetoed);
  if (filtro === "activos") return lugares.filter((lugar) => lugar.active && !lugar.vetoed);
  return lugares;
}

const FILTROS: Array<{ valor: FiltroDeLugares; etiqueta: string }> = [
  { valor: "todos", etiqueta: "Todos" },
  { valor: "activos", etiqueta: "Activos" },
  { valor: "vetados", etiqueta: "Vetados" },
];

/**
 * Lista de moteles y hoteles del sistema, con el cargo de transporte de cada
 * uno y el control para vetarlos. Un lugar vetado deja de ofrecerse en todos los
 * formularios y en el chat de reserva, aunque siga activo.
 */
export default function LugaresPreestablecidos({
  lugares,
  onEditar,
  onNuevo,
  onEliminar,
  onCambio,
}: {
  lugares: PresetLocation[];
  onEditar: (lugar: PresetLocation) => void;
  onNuevo: () => void;
  onEliminar: (lugar: PresetLocation) => void;
  /** Recibe el lugar ya actualizado tras vetar o quitar el veto. */
  onCambio: (lugar: PresetLocation) => void;
}) {
  const [filtro, setFiltro] = useState<FiltroDeLugares>("todos");
  const [conMotivo, setConMotivo] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const visibles = filtrarLugares(lugares, filtro);
  const vetados = lugares.filter((lugar) => lugar.vetoed).length;

  async function cambiarVeto(lugar: PresetLocation, motivo: string) {
    const vetar = !lugar.vetoed;
    const resultado = await cambiarVetoDeLugar(lugar.id, vetar, motivo);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return false;
    }
    iniciar(() => onCambio({ ...lugar, ...resultado.data }));
    setConMotivo(null);
    toast.success(vetar ? `${lugar.name} quedó vetado` : `Se quitó el veto de ${lugar.name}`);
    return true;
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-heading text-3xl">Moteles y hoteles</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Cada lugar lleva su cargo de transporte al cliente; con cargo 0 no se cobra. Una ubicación compartida a pocos metros de un lugar se cobra como ese lugar. Un lugar vetado no recibe servicios.
          </p>
        </div>
        <button onClick={onNuevo} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#C5A55A] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#C5A55A]">
          <Plus size={16} />Nueva ubicación
        </button>
      </div>

      <div role="group" aria-label="Filtrar lugares" className="mb-4 flex flex-wrap gap-2">
        {FILTROS.map(({ valor, etiqueta }) => (
          <button
            key={valor}
            type="button"
            aria-pressed={filtro === valor}
            onClick={() => setFiltro(valor)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-xs uppercase tracking-wider",
              filtro === valor ? "border-[#C5A55A] bg-[#C5A55A]/10 text-[#E8D5A3]" : "border-zinc-800 text-zinc-500 hover:text-zinc-300",
            )}
          >
            {etiqueta}
            {valor === "vetados" && vetados > 0 ? ` (${vetados})` : ""}
          </button>
        ))}
      </div>

      {visibles.length === 0 && <p className="rounded-xl border border-zinc-800 bg-[#0A0A0A] p-4 text-sm text-zinc-500">No hay lugares en este filtro.</p>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibles.map((lugar) => (
          <article key={lugar.id} className={cn("rounded-2xl border bg-[#0A0A0A] p-5", lugar.vetoed ? "border-red-900/60" : "border-zinc-800")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-heading text-2xl text-white">{lugar.name}</h3>
                <p className="mt-2 flex gap-2 text-sm text-zinc-500"><MapPin size={15} className="mt-0.5 shrink-0 text-[#C5A55A]" />{lugar.address}</p>
              </div>
              {lugar.vetoed ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-400/50 px-2 py-1 text-[10px] uppercase tracking-wider text-red-400"><Ban size={11} />Vetado</span>
              ) : (
                <span className={cn("shrink-0 rounded-full border px-2 py-1 text-[10px] uppercase tracking-wider", lugar.active ? "border-[#C5A55A]/50 text-[#E8D5A3]" : "border-zinc-800 text-zinc-600")}>{lugar.active ? "Activa" : "Inactiva"}</span>
              )}
            </div>
            <p className="mt-3 text-sm text-[#C5A55A]">
              {Number(lugar.transportCharge) > 0 ? `Transporte $${formatCurrency(lugar.transportCharge)}` : "Sin cargo de transporte"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {Number(lugar.radiusM) > 0
                ? `Cobro por cercanía: hasta ${Number(lugar.radiusM)} m`
                : "Sin cobro por cercanía"}
            </p>
            {lugar.vetoed && lugar.vetoedReason && <p className="mt-2 text-xs text-red-300/80">Motivo: {lugar.vetoedReason}</p>}

            {conMotivo === lugar.id ? (
              <ConfirmarConMotivo
                className="mt-4"
                pregunta={lugar.vetoed ? `¿Por qué se quita el veto de ${lugar.name}?` : `¿Por qué se veta ${lugar.name}?`}
                etiquetaConfirmar={lugar.vetoed ? "Quitar veto" : "Vetar"}
                tono={lugar.vetoed ? "dorado" : "peligro"}
                pendiente={pendiente}
                onConfirmar={(motivo) => cambiarVeto(lugar, motivo)}
                onCancelar={() => setConMotivo(null)}
              />
            ) : (
              <div className="mt-5 flex gap-2">
                <button onClick={() => onEditar(lugar)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-700 py-3 text-xs text-zinc-300"><Pencil size={14} />Editar</button>
                <button
                  onClick={() => setConMotivo(lugar.id)}
                  className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs", lugar.vetoed ? "border-[#C5A55A]/50 text-[#C5A55A]" : "border-zinc-700 text-zinc-300 hover:border-red-900 hover:text-red-400")}
                >
                  {lugar.vetoed ? <ShieldCheck size={14} /> : <Ban size={14} />}{lugar.vetoed ? "Quitar veto" : "Vetar"}
                </button>
                <button onClick={() => onEliminar(lugar)} className="min-h-11 rounded-xl border border-zinc-800 px-4 text-zinc-500 hover:border-red-900 hover:text-red-400" aria-label={`Eliminar ${lugar.name}`}><Trash2 size={15} /></button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
