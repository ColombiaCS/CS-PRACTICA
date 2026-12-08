import { notFound, redirect } from "next/navigation";

import PantallaDeDuplicado from "@/components/erp/duplicados/pantalla-de-duplicado";
import { getCurrentUser } from "@/lib/auth";
import { getDuplicado } from "@/lib/data/duplicados";

export const dynamic = "force-dynamic";

export default async function DuplicadoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const usuario = await getCurrentUser();
  if (!usuario) redirect("/ingresar");
  if (usuario.rol !== "admin") redirect("/ingresar");

  const { id } = await params;
  // Un fallo no se degrada a una pantalla vacia: alguien podria decidir a ciegas.
  let detalle;
  try {
    detalle = await getDuplicado(id);
  } catch {
    notFound();
  }
  return <PantallaDeDuplicado base="/admin" detalle={detalle} />;
}
