/** Respuesta de `GET /referrals/me`: lo que el cliente ve de sus referidos. */
export type ResumenDeReferidos = {
  codigo: string;
  cupo: { usados: number; maximo: number; disponibles: number };
  referidos: Array<{
    estado: "registrado" | "servicio_cuadrado";
    /** ISO 8601. */
    desde: string;
  }>;
  /** Servicios gratis que ya gano (ciclos de tres completos). */
  premiosGanados: number;
};

/** Lo que ven el admin y el jefe de los referidos de un cliente. */
export type ReferidosDeUnCliente = {
  total: number;
  cuadrados: number;
  enCiclo: number;
  premiosGanados: number;
  referidoPor: string | null;
};

/** El codigo que llega en el enlace de invitacion, o `null` si no sirve. */
export function codigoDeInvitacion(valor: string | undefined): string | null {
  if (!valor) return null;
  const limpio = valor.trim().toUpperCase().replace(/[\s-]/g, "");
  return /^[A-HJKMNP-Z2-9]{8}$/.test(limpio) ? limpio : null;
}
