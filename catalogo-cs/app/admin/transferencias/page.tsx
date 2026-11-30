import ControlDeTransferencias from "@/components/erp/control-de-transferencias";
import { ErpPageHeader } from "@/components/erp/primitives";
import { getControlDeTransferencias } from "@/lib/data/transferencias";

export const dynamic = "force-dynamic";

/**
 * Control de transferencias: lo aprobado, lo duplicado, lo rebotado y lo
 * rechazado, con quien lo marco y por que. Es donde se busca en que paso no
 * cuadro el dinero.
 */
export default async function TransferenciasPage() {
  const control = await getControlDeTransferencias();
  return (
    <div className="flex flex-col gap-6">
      <ErpPageHeader
        title="Transferencias"
        description="Estado de cada comprobante y rastro de lo que se marco como duplicado, rebotado o rechazado"
      />
      <ControlDeTransferencias control={control} />
    </div>
  );
}
