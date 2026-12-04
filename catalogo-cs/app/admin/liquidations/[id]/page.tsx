import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Una fecha de calendario valida; cualquier otra cosa se descarta, no se reenvia. */
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * El corte de una empleada ahora es la seccion Servicios de su ficha de dinero.
 *
 * El id de la ruta es el de la empleada y el periodo llega en `start` y `end`;
 * se reenvian tal cual para que un enlace guardado abra la misma semana. Sin
 * ellos la ficha usa la semana operativa en curso.
 */
export default async function LiquidacionEmpleadaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol !== "admin" && user.rol !== "jefe") redirect("/admin/dashboard");

  const [{ id }, { start, end }] = await Promise.all([params, searchParams]);
  const destino = new URLSearchParams();
  if (start && FECHA.test(start)) destino.set("start", start);
  if (end && FECHA.test(end)) destino.set("end", end);
  destino.set("seccion", "servicios");
  redirect(`/admin/dinero/${encodeURIComponent(id)}?${destino.toString()}`);
}
