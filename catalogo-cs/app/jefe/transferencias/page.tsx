import { redirect } from "next/navigation";

import ListaDeComprobantes from "@/components/erp/comprobantes/lista-de-comprobantes";
import { ErpPageHeader } from "@/components/erp/primitives";
import { getCurrentUser } from "@/lib/auth";
import { estadoDeLaBandeja } from "@/lib/comprobantes-por-autorizar";
import { getComprobantesPorAutorizar } from "@/lib/data/comprobantes-por-autorizar";

export const dynamic = "force-dynamic";

/** Comprobantes de las modelos del jefe (el admin que entra aqui ve todos). */
export default async function TransferenciasDelJefePage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string }>;
}) {
  const usuario = await getCurrentUser();
  if (!usuario) redirect("/ingresar");
  if (usuario.rol !== "jefe" && usuario.rol !== "admin") redirect("/ingresar");

  const estado = estadoDeLaBandeja((await searchParams).estado);
  const [lista, pendientes] = await Promise.all([
    getComprobantesPorAutorizar(estado),
    estado === "pendiente" ? null : getComprobantesPorAutorizar("pendiente"),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Transferencias"
        description="Las transferencias no se comprueban solas: cada comprobante espera tu autorización"
      />
      <ListaDeComprobantes
        base={usuario.rol === "admin" ? "/admin" : "/jefe"}
        estado={estado}
        pendientes={(pendientes ?? lista).pendientes}
        items={lista.items}
      />
    </div>
  );
}
