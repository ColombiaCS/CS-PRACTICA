"use client";

import { useId, useMemo, useState } from "react";
import { Check, MapPin } from "lucide-react";

import { formatCurrency } from "@/lib/calculations";

/** Un lugar registrado, activo y no vetado, tal como lo ofrece el backend. */
export type LugarElegible = {
  id: string;
  name: string;
  address: string | null;
  transportCharge: number;
};

const sinAcentos = (texto: string) =>
  texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Lista de moteles con buscador para elegir donde fue el servicio.
 *
 * Es una lista a la vista y no un desplegable: en el telefono se busca y se
 * toca sin que un menu flotante se salga de la pantalla. El cargo de transporte
 * se muestra solo como dato; el monto lo declara quien registra el servicio.
 * Lo que no este en la lista se escribe aparte, en el campo de texto libre.
 */
export default function SelectorDeLugar({
  lugares,
  valor,
  onChange,
}: {
  lugares: LugarElegible[];
  valor: string | null;
  onChange: (id: string | null) => void;
}) {
  const [busqueda, setBusqueda] = useState("");
  const idBusqueda = useId();

  const visibles = useMemo(() => {
    const termino = sinAcentos(busqueda.trim());
    if (!termino) return lugares;
    return lugares.filter((lugar) =>
      sinAcentos(`${lugar.name} ${lugar.address ?? ""}`).includes(termino),
    );
  }, [lugares, busqueda]);

  if (lugares.length === 0) return null;

  return (
    <div className="space-y-2">
      <input
        id={idBusqueda}
        type="search"
        value={busqueda}
        onChange={(evento) => setBusqueda(evento.target.value)}
        aria-label="Buscar motel de la lista"
        placeholder="Buscar motel"
        className="w-full rounded-xl border border-white/10 bg-black px-3.5 py-3 text-sm text-gray-100 outline-none placeholder:text-gray-600 focus:border-[#C5A55A]"
      />
      <ul
        aria-label="Moteles registrados"
        className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-black p-1.5"
      >
        {visibles.length === 0 ? (
          <li className="px-3 py-3 text-xs text-gray-500">
            Ningún motel coincide. Escribe la ubicación abajo.
          </li>
        ) : (
          visibles.map((lugar) => {
            const elegido = lugar.id === valor;
            return (
              <li key={lugar.id}>
                <button
                  type="button"
                  aria-pressed={elegido}
                  onClick={() => onChange(elegido ? null : lugar.id)}
                  className={`flex min-h-12 w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition ${
                    elegido
                      ? "border-[#C5A55A] bg-[#C5A55A]/10 text-[#E8D5A3]"
                      : "border-transparent text-gray-300 hover:border-white/10"
                  }`}
                >
                  {elegido ? (
                    <Check size={16} className="mt-0.5 shrink-0 text-[#C5A55A]" aria-hidden="true" />
                  ) : (
                    <MapPin size={16} className="mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{lugar.name}</span>
                    {lugar.address ? (
                      <span className="block truncate text-xs text-gray-500">{lugar.address}</span>
                    ) : null}
                  </span>
                  {lugar.transportCharge > 0 ? (
                    <span className="shrink-0 text-xs text-[#C5A55A]">
                      Transporte {formatCurrency(lugar.transportCharge)}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
