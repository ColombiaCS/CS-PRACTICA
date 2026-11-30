"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { formatCurrency } from "@/lib/calculations";
import { leerZonas, type ZonaDeTarifa } from "@/lib/zonas-de-tarifa";
import { deleteZone, importZones } from "@/app/admin/transport/actions";

/**
 * Zonas con precio de traslado. El precio de un servicio a una direccion externa
 * sale de la zona en la que cae el pin del cliente; fuera de toda zona se cobra
 * la tarifa fija de arriba. El chofer cobra la mitad.
 *
 * La lista se carga pegando una zona por linea: es como el admin ya la tiene, y
 * volver a pegarla con precios nuevos actualiza por nombre.
 */
export default function ZonasDeTarifaPanel({ inicial }: { inicial: ZonaDeTarifa[] }) {
  const [zonas, setZonas] = useState(inicial);
  const [texto, setTexto] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [pendiente, startTransition] = useTransition();

  function cargar() {
    const { zonas: validas, errores: malas } = leerZonas(texto);
    setErrores(malas);
    if (malas.length > 0 || validas.length === 0) {
      if (malas.length === 0) toast.error("Pega al menos una zona.");
      return;
    }
    startTransition(async () => {
      const r = await importZones(validas);
      if (!r.ok) return void toast.error(r.error);
      setZonas(r.data.zonas);
      setTexto("");
      toast.success(`${r.data.creadas} creadas, ${r.data.actualizadas} actualizadas`);
    });
  }

  function quitar(zona: ZonaDeTarifa) {
    if (!confirm(`¿Quitar la zona "${zona.nombre}"?`)) return;
    startTransition(async () => {
      const r = await deleteZone(zona.id);
      if (!r.ok) return void toast.error(r.error);
      setZonas((actuales) => actuales.filter((z) => z.id !== zona.id));
    });
  }

  return (
    <section aria-label="Zonas con precio" className="mt-8 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-zinc-200">Zonas con precio de traslado</h3>
        <p className="mt-1 text-xs text-zinc-500">
          Una zona por línea: nombre; latitud; longitud; precio; radio en metros (opcional,
          800 por defecto).
        </p>
      </div>

      {zonas.length === 0 ? (
        <p className="text-xs text-zinc-500">
          Todavía no hay zonas: todas las direcciones externas pagan la tarifa fija.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800/60 rounded-xl border border-zinc-800">
          {zonas.map((zona) => (
            <li key={zona.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm text-white">{zona.nombre}</p>
                <p className="text-[11px] text-zinc-500">
                  {zona.centroLat.toFixed(5)}, {zona.centroLng.toFixed(5)} · radio {zona.radioM} m
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-sm font-semibold tabular-nums text-[#E8D5A3]">
                  {formatCurrency(zona.precio)}
                </span>
                <button
                  type="button"
                  onClick={() => quitar(zona)}
                  disabled={pendiente}
                  aria-label={`Quitar ${zona.nombre}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-800 text-zinc-500 hover:text-red-400 disabled:opacity-50"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <label className="block text-xs text-zinc-400">
        <span className="mb-1 block">Pegar zonas</span>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={5}
          placeholder={"Centro; 20.5888; -100.3899; 120\nEl Refugio; 20.6350; -100.4400; 150; 1200"}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-brand-gold"
        />
      </label>
      {errores.length > 0 ? (
        <ul role="alert" className="space-y-1 text-xs text-red-400">
          {errores.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        onClick={cargar}
        disabled={pendiente || !texto.trim()}
        aria-busy={pendiente}
        className="min-h-11 rounded-lg border border-[#C5A55A] px-5 text-xs font-bold uppercase tracking-wider text-[#C5A55A] transition-colors hover:bg-[#C5A55A] hover:text-black disabled:opacity-40"
      >
        Cargar zonas
      </button>
    </section>
  );
}
