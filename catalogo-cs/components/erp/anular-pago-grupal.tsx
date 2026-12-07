"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import ConfirmarConMotivo from "@/components/erp/confirmar-con-motivo";
import { anularPagoGrupalAction } from "@/lib/actions/correcciones-del-servicio";

/**
 * Anula un pago ya aplicado a un servicio grupal (solo admin).
 *
 * El pago queda rechazado, el saldo vuelve a subir y el comprobante regresa a
 * "aprobado": desde ahi se puede aplicar a otro pago o marcar como rebotado. El
 * motivo queda en la auditoria del grupo.
 */
export default function AnularPagoGrupal({
  servicioId,
  pagoId,
}: {
  servicioId: string;
  pagoId: string;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [pendiente, startTransition] = useTransition();

  function anular(motivo: string) {
    return new Promise<boolean>((resolver) => {
      startTransition(async () => {
        const resultado = await anularPagoGrupalAction(servicioId, pagoId, motivo);
        if (!resultado.ok) {
          toast.error(resultado.error);
          resolver(false);
          return;
        }
        toast.success("Pago anulado. El comprobante quedó disponible de nuevo.");
        setAbierto(false);
        router.refresh();
        resolver(true);
      });
    });
  }

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="min-h-11 rounded-xl border border-zinc-800 px-3 py-2 text-[12px] font-semibold text-zinc-300 transition-colors hover:border-red-400/50 hover:text-red-400"
      >
        Anular pago
      </button>
    );
  }

  return (
    <ConfirmarConMotivo
      className="basis-full"
      pregunta="¿Por qué se anula este pago?"
      etiquetaConfirmar="Anular pago"
      pendiente={pendiente}
      onConfirmar={anular}
      onCancelar={() => setAbierto(false)}
    />
  );
}
