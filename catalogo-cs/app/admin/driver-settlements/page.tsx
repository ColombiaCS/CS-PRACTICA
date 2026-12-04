import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";

/**
 * Los cortes de choferes son la pestana Choferes del dinero del personal.
 *
 * Esta ruta solo existe para no romper enlaces y marcadores. Solo el
 * administrador: el backend limita `transport-operations/driver-settlements` a
 * ese rol, y quien no lo es vuelve al Centro de Mando en vez de ver un error.
 */
export default async function DriverSettlementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/ingresar");
  if (user.rol !== "admin") redirect("/admin/dashboard");

  redirect("/admin/dinero?tab=choferes");
}
