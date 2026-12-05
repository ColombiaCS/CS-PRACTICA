import type { EmployeeHistory } from "@/lib/types";

import ActividadPorMes from "./actividad-por-mes";
import LineaDeTiempo from "./linea-de-tiempo";
import Relaciones from "./relaciones";
import ServiciosDeLaModelo from "./servicios-de-la-modelo";

export { default as Trayectoria } from "./trayectoria";

/**
 * El detalle del historial dentro del expediente: mes a mes, con quien trabaja,
 * sus servicios con los viajes y la linea de tiempo. La trayectoria va aparte
 * porque se pinta arriba, junto a la cabecera.
 */
export function HistorialDetalle({ historial }: { historial: EmployeeHistory }) {
  return (
    <div className="flex flex-col gap-6">
      <ActividadPorMes porMes={historial.porMes} />
      <Relaciones historial={historial} />
      <ServiciosDeLaModelo
        servicios={historial.servicios}
        total={historial.resumen.serviciosTotales}
      />
      <LineaDeTiempo eventos={historial.eventos} recortados={historial.eventosRecortados} />
    </div>
  );
}
