/*
 * Retos propios de la empleada o el chofer (`GET /challenges/mine`). Vive
 * aparte de `lib/types.ts` porque lo consume un componente generico que no
 * depende de ningun portal.
 */

export type MetricaDeReto = "kpi_score" | "services" | "revenue";

export type EstadoDeReto = "active" | "finished";

export type PuestoDelTop = {
  posicion: number;
  nombre: string;
  valor: number;
  esMio: boolean;
};

export type RetoDelPersonal = {
  id: string;
  title: string;
  metric: MetricaDeReto;
  status: EstadoDeReto;
  startsAt: string;
  endsAt: string;
  participantes: number;
  miPosicion: number | null;
  miValor: number;
  gane: boolean;
  top: PuestoDelTop[];
  /** Con condiciones el reto sigue bloqueado hasta que el admin lo desbloquea. */
  requiereDesbloqueo?: boolean;
  desbloqueado?: boolean;
  condiciones?: { texto: string; cumplida: boolean }[];
  /** Choferes: encuestas de viaje contestadas frente a la meta del reto. */
  encuestas?: { respondidas: number; meta: number } | null;
};

export const ETIQUETA_DE_METRICA: Record<MetricaDeReto, string> = {
  kpi_score: "Puntaje de desempeño",
  services: "Servicios completados",
  revenue: "Ingresos generados",
};
