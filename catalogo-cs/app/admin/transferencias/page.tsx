import ListaDeComprobantes from "@/components/erp/comprobantes/lista-de-comprobantes";
import ControlDeTransferencias from "@/components/erp/control-de-transferencias";
import { ErpPageHeader } from "@/components/erp/primitives";
import { estadoDeLaBandeja } from "@/lib/comprobantes-por-autorizar";
import { getComprobantesPorAutorizar } from "@/lib/data/comprobantes-por-autorizar";
import { getControlDeTransferencias } from "@/lib/data/transferencias";
import { optionalSource } from "@/lib/optional-source";

export const dynamic = "force-dynamic";

/**
 * Transferencias: arriba la bandeja de comprobantes por autorizar (el mismo
 * recorrido que ve el jefe, con todo el equipo) y debajo el control de lo
 * aprobado, duplicado, rebotado y rechazado, con quien lo marco y por que. Es
 * donde se busca en que paso no cuadro el dinero.
 */
export default async function TransferenciasPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string }>;
}) {
  const estado = estadoDeLaBandeja((await searchParams).estado);
  const [control, bandeja, pendientes] = await Promise.all([
    getControlDeTransferencias(),
    optionalSource(getComprobantesPorAutorizar(estado), null, "comprobantes por autorizar"),
    estado === "pendiente"
      ? null
      : optionalSource(getComprobantesPorAutorizar("pendiente"), null, "comprobantes por autorizar"),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Transferencias"
        description="Comprobantes por autorizar y rastro de lo que se marco como duplicado, rebotado o rechazado"
      />
      {bandeja ? (
        <ListaDeComprobantes
          base="/admin"
          estado={estado}
          pendientes={(pendientes ?? bandeja).pendientes}
          items={bandeja.items}
        />
      ) : null}
      <ControlDeTransferencias control={control} />
    </div>
  );
}
