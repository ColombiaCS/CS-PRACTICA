import { redirect } from "next/navigation";

import AccesoClientesPanel from "@/components/admin/clientes/acceso-clientes-panel";
import {
  getAjustesDeAcceso,
  getSolicitudesDeAcceso,
} from "@/lib/actions/acceso-clientes";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Solo el admin: el jefe ve el estado de cada cliente en su ficha, pero no
 * tiene el interruptor ni la bandeja.
 */
export default async function AccesoClientesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol !== "admin") redirect("/ingresar");

  /*
   * Sin `optionalSource`: un ajuste vacio por un fallo de red se leeria como
   * "el modo esta abierto", y alguien podria decidir sobre esa lectura falsa.
   */
  const [ajustes, solicitudes] = await Promise.all([
    getAjustesDeAcceso(),
    getSolicitudesDeAcceso("en_espera"),
  ]);

  return (
    <AccesoClientesPanel
      ajustesIniciales={ajustes}
      solicitudesIniciales={solicitudes.items}
      totalInicial={solicitudes.total}
    />
  );
}
