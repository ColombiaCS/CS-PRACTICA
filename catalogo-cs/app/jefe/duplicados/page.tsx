import { redirect } from "next/navigation";

import ListaDeDuplicados from "@/components/erp/duplicados/lista-de-duplicados";
import { ErpPageHeader } from "@/components/erp/primitives";
import { getCurrentUser } from "@/lib/auth";
import { getDuplicados } from "@/lib/data/duplicados";

export const dynamic = "force-dynamic";

/** Duplicados de las modelos del jefe (el admin que entra aqui ve todos). */
export default async function DuplicadosDelJefePage() {
  const usuario = await getCurrentUser();
  if (!usuario) redirect("/ingresar");
  if (usuario.rol !== "jefe" && usuario.rol !== "admin") redirect("/ingresar");

  const lista = await getDuplicados();
  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Duplicados"
        description="Comprobantes con una clave de rastreo ya usada; el cliente no recibe ningún aviso"
      />
      <ListaDeDuplicados base="/jefe" items={lista.items} />
    </div>
  );
}
