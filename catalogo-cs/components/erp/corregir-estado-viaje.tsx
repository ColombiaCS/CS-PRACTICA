"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Wrench } from "lucide-react";
import { toast } from "sonner";

import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { corregirEstadoDeViaje, type CorreccionDeViaje } from "@/lib/data/services";
import { desdeHoraDelNegocio, paraInputDeFechaHora } from "@/lib/locale";

/**
 * Corrige a mano un viaje: su estado, lo que se le paga al chofer y la hora en
 * que termino.
 *
 * Los estados de un viaje solo avanzan y solo los mueve el chofer desde su
 * portal o el chat. Un toque equivocado --marcar "ya recogi" antes de tiempo--
 * no se podia deshacer desde ningun sitio, y el resto del flujo seguia adelante
 * con el dato malo.
 *
 * Un viaje abierto puede volver atras o cerrarse. Uno ya cerrado solo pasa
 * entre finalizado y cancelado, y se puede arreglar su pago y su hora de fin;
 * nunca vuelve a un estado abierto. Un viaje de transporte externo se cierra y
 * se corrige por su propio camino, asi que aqui no aparece cerrado.
 */

const ABIERTOS = [
  { valor: "aceptado", texto: "Aceptado, sin salir" },
  { valor: "en_camino", texto: "En camino" },
  { valor: "llegado", texto: "Llegó al punto" },
  { valor: "en_curso", texto: "Con la modelo a bordo" },
] as const;

const FINALES = [
  { valor: "finalizado", texto: "Finalizado" },
  { valor: "cancelado", texto: "Cancelado" },
] as const;

type Estado = CorreccionDeViaje["estado"];

export default function CorregirEstadoViaje({
  tripId,
  estadoActual,
  proveedor = "interno",
  driverPayout = 0,
  horaFinViaje = null,
  enCortePagado = false,
}: {
  tripId: string;
  estadoActual: string;
  proveedor?: string;
  driverPayout?: number;
  horaFinViaje?: string | null;
  /** El viaje ya esta en un corte de chofer pagado. */
  enCortePagado?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState("");
  const [pago, setPago] = useState(String(Number(driverPayout) || 0));
  const [fin, setFin] = useState(horaFinViaje ? paraInputDeFechaHora(new Date(horaFinViaje)) : "");
  const [error, setError] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [pendiente, startTransition] = useTransition();

  const cerrado = estadoActual === "finalizado" || estadoActual === "cancelado";
  // Un viaje externo cerrado tiene su propio camino (tarifa, captura de Uber).
  if (cerrado && proveedor !== "interno") return null;

  const destino = estado || estadoActual;
  const tocaPago = destino === "finalizado";
  const opciones = cerrado
    ? FINALES.filter((opcion) => opcion.valor !== estadoActual)
    : proveedor === "interno"
      ? [...ABIERTOS, ...FINALES]
      : [...ABIERTOS];

  function cerrarFormulario() {
    setAbierto(false);
    setConfirmando(false);
    setEstado("");
    setError(null);
  }

  /** Arma lo que cambio respecto a lo guardado; null si algo no es valido. */
  function armarCambios(): CorreccionDeViaje | null {
    const cambios: CorreccionDeViaje = {};
    if (estado) cambios.estado = estado as Estado;
    if (tocaPago) {
      const importe = Number(pago.replace(",", "."));
      if (!Number.isFinite(importe) || importe < 0) {
        setError("El pago debe ser un importe de cero o más.");
        return null;
      }
      if (importe !== Number(driverPayout)) cambios.driverPayout = importe;
      const hora = fin ? desdeHoraDelNegocio(fin) : null;
      if (fin && !hora) {
        setError("Escribe una hora de fin válida.");
        return null;
      }
      const anterior = horaFinViaje ? paraInputDeFechaHora(new Date(horaFinViaje)) : "";
      if (hora && fin !== anterior) cambios.horaFinViaje = hora.toISOString();
    }
    if (Object.keys(cambios).length === 0) {
      setError("No hay nada que cambiar.");
      return null;
    }
    setError(null);
    return cambios;
  }

  function corregir(motivo: string) {
    const cambios = armarCambios();
    if (!cambios) return false;
    return new Promise<boolean>((resolver) => {
      startTransition(async () => {
        const resultado = await corregirEstadoDeViaje(tripId, cambios, motivo);
        if (!resultado.success) {
          toast.error(resultado.error);
          resolver(false);
          return;
        }
        toast.success("Viaje corregido. Queda anotado quién lo hizo.");
        cerrarFormulario();
        router.refresh();
        resolver(true);
      });
    });
  }

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title="Corregir el viaje a mano"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A]"
      >
        <Wrench size={12} />
        Corregir
      </button>
    );
  }

  return (
    <div className="flex min-w-60 flex-col gap-2 rounded-lg border border-[#C5A55A]/30 bg-[#C5A55A]/[0.05] p-2.5">
      <label htmlFor={`${id}-estado`} className="text-[11px] text-zinc-400">
        Debería estar en
      </label>
      <select
        id={`${id}-estado`}
        value={estado}
        onChange={(evento) => setEstado(evento.target.value)}
        className="min-h-11 w-full rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-2 text-base text-zinc-200 outline-none focus:border-[#C5A55A]"
      >
        <option value="">{cerrado ? "Sin cambiar de estado" : "Elige un estado"}</option>
        {opciones
          .filter((opcion) => opcion.valor !== estadoActual)
          .map((opcion) => (
            <option key={opcion.valor} value={opcion.valor}>
              {opcion.texto}
            </option>
          ))}
      </select>

      {tocaPago ? (
        <>
          <label htmlFor={`${id}-pago`} className="text-[11px] text-zinc-400">
            Pago al chofer
          </label>
          <input
            id={`${id}-pago`}
            inputMode="decimal"
            value={pago}
            onChange={(evento) => setPago(evento.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-error`}
            className="min-h-11 w-full rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-2 text-base tabular-nums text-zinc-200 outline-none focus:border-[#C5A55A] aria-[invalid=true]:border-red-400/60"
          />
          <label htmlFor={`${id}-fin`} className="text-[11px] text-zinc-400">
            Hora de fin (Ciudad de México)
          </label>
          <input
            id={`${id}-fin`}
            type="datetime-local"
            value={fin}
            onChange={(evento) => setFin(evento.target.value)}
            className="min-h-11 w-full rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-2 text-base text-zinc-200 outline-none focus:border-[#C5A55A]"
          />
          {enCortePagado ? (
            <p className="text-[11px] text-zinc-500">
              Este viaje ya está en un corte pagado: no se reescribe, la diferencia se anota como
              ajuste en la semana abierta.
            </p>
          ) : null}
        </>
      ) : null}

      <p
        id={`${id}-error`}
        role={error ? "alert" : undefined}
        className={error ? "text-[11px] text-red-400" : "sr-only"}
      >
        {error ?? ""}
      </p>

      {confirmando ? (
        <ConfirmarConMotivo
          tono="dorado"
          pregunta="Qué pasó"
          etiquetaConfirmar="Corregir"
          pendiente={pendiente}
          onConfirmar={corregir}
          onCancelar={cerrarFormulario}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={cerrarFormulario}
            className="min-h-11 rounded-lg border border-zinc-800 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 transition-colors hover:text-zinc-300"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              if (armarCambios()) setConfirmando(true);
            }}
            className="min-h-11 rounded-lg border border-[#C5A55A]/50 py-2 text-[10px] font-bold uppercase tracking-wider text-[#E8D5A3] transition-colors hover:bg-[#C5A55A] hover:text-black"
          >
            Continuar
          </button>
        </div>
      )}
    </div>
  );
}
