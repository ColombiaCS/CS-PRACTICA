"use client";

import { useRouter } from "next/navigation";

import EstadoDeBaja from "@/components/admin/estado-de-baja";
import QuitarOReactivarPersona from "@/components/admin/quitar-o-reactivar-persona";
import type { TipoDePersona } from "@/lib/baja-de-personas";

/**
 * Aviso en la ficha de una persona dada de baja, con el motivo y el boton para
 * reactivarla. No pinta nada si la cuenta sigue vigente o quien mira no es
 * admin: el backend solo deja reactivar al admin, y un boton que da 403 no
 * ayuda a nadie.
 */
export default function BandaDeBaja({
  tipo,
  id,
  nombre,
  dadoDeBajaAt,
  dadoDeBajaMotivo,
  esAdmin,
}: {
  tipo: TipoDePersona;
  id: string;
  nombre: string;
  dadoDeBajaAt?: string | null;
  dadoDeBajaMotivo?: string | null;
  esAdmin: boolean;
}) {
  const router = useRouter();
  if (!dadoDeBajaAt) return null;
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-2xl border border-red-500/30 bg-red-950/30 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <EstadoDeBaja dadoDeBajaAt={dadoDeBajaAt} />
        <p className="text-xs leading-relaxed text-zinc-400">
          No puede iniciar sesión ni recibir asignaciones; su historial y su
          dinero se conservan.
          {dadoDeBajaMotivo ? ` Motivo: ${dadoDeBajaMotivo}` : ""}
        </p>
      </div>
      {esAdmin && (
        <QuitarOReactivarPersona
          tipo={tipo}
          id={id}
          nombre={nombre}
          dadoDeBajaAt={dadoDeBajaAt}
          onResultado={() => router.refresh()}
          className="min-h-11 rounded-xl border border-[#C5A55A]/50 px-4 text-[#E8D5A3]"
        />
      )}
    </div>
  );
}
