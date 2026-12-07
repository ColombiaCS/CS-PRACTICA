import { AlertTriangle, MapPinned } from "lucide-react";

import {
  advertenciaPorAprobar,
  cobradoComo,
  ubicacionCercaDeVetado,
  type CamposDeCercania,
} from "@/lib/cobro-por-cercania";

/**
 * Lo que el cobro por cercania deja a la vista del jefe y del admin: con que
 * lugar se equiparo el transporte y, si el pin cayo junto a un lugar vetado, la
 * advertencia (pendiente o ya aprobada). No pinta nada si no hay ninguna de las
 * dos cosas, para no dejar una caja vacia en cada servicio.
 */
export default function AvisoDeCercania({
  servicio,
  className = "",
}: {
  servicio: CamposDeCercania;
  className?: string;
}) {
  const equivalente = cobradoComo(servicio);
  const vetado = ubicacionCercaDeVetado(servicio);
  if (!equivalente && !vetado) return null;
  const porAprobar = advertenciaPorAprobar(servicio);

  return (
    <div className={`space-y-2 ${className}`}>
      {equivalente && (
        <p className="flex items-start gap-2 text-xs text-[#E8D5A3]">
          <MapPinned size={14} className="mt-0.5 shrink-0 text-[#C5A55A]" aria-hidden="true" />
          {equivalente}
        </p>
      )}
      {vetado && (
        <p
          role={porAprobar ? "alert" : undefined}
          className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
            porAprobar
              ? "border-red-400/50 bg-red-500/10 text-red-200"
              : "border-zinc-800 bg-black text-zinc-400"
          }`}
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {vetado}.{" "}
            {porAprobar
              ? "Aprueba la ubicación al aceptar o rechaza el servicio."
              : "La ubicación ya fue aprobada."}
          </span>
        </p>
      )}
    </div>
  );
}
