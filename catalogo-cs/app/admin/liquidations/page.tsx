import { redirect } from "next/navigation";

/**
 * La hoja de corte se fundio con el dinero del personal.
 *
 * Eran dos pantallas apiladas sobre la misma poblacion y la misma semana, con
 * columnas que no cuadraban entre si. Esta ruta solo existe para no romper los
 * enlaces y marcadores que ya apuntaban a ella, como `/admin/cartera`.
 */
export default function LiquidationsPage() {
  redirect("/admin/dinero");
}
