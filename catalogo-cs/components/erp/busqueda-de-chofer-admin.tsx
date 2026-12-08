"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import DetenerBusquedaChofer, {
  type BusquedaDelViaje,
} from "@/components/erp/detener-busqueda-chofer";
import {
  changeTripTransportAction,
  detenerBusquedaAction,
  reanudarBusquedaAction,
} from "@/lib/data/services";

/**
 * La busqueda de chofer de un viaje en el expediente del admin: enlaza el
 * componente generico con las acciones de servidor del admin y refresca la
 * ficha al terminar. Asignar a mano un chofer sigue siendo "Otro chofer"
 * (`ReasignarChofer`), que convive en la misma celda.
 */
export default function BusquedaDeChoferAdmin({
  tripId,
  viaje,
}: {
  tripId: string;
  viaje: BusquedaDelViaje;
}) {
  const router = useRouter();

  return (
    <DetenerBusquedaChofer
      viaje={viaje}
      onDetener={async (motivo) => {
        const resultado = await detenerBusquedaAction(tripId, motivo);
        if (resultado.success) router.refresh();
        return resultado;
      }}
      onReanudar={async () => {
        const resultado = await reanudarBusquedaAction(tripId);
        if (resultado.success) router.refresh();
        return resultado;
      }}
      onUber={async () => {
        const resultado = await changeTripTransportAction(tripId, "uber");
        if (!resultado.success) {
          toast.error(resultado.error);
          return;
        }
        toast.success("Método de transporte actualizado");
        router.refresh();
      }}
    />
  );
}
