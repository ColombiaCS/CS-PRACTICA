"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

import { COMPROBANTE_POR_AUTORIZAR, rutaDeComprobantes } from "@/lib/comprobantes-por-autorizar";

/**
 * Levanta el aviso en cuanto llega un comprobante de transferencia y refresca la
 * pantalla para que el bloque de pendientes lo cuente.
 *
 * No pinta nada: se monta en el layout del panel. El aviso no repite datos del
 * cliente ni importes; el detalle se lee en la pantalla donde se autoriza. El
 * evento puede llegar dos veces al admin (por su canal y por el del jefe), asi
 * que el toast lleva el id del comprobante y se funde en uno solo.
 */
export default function AvisosDeComprobantes({ base }: { base: "/admin" | "/jefe" }) {
  const router = useRouter();

  useEffect(() => {
    let fuente: EventSource | null = null;
    let reintento: ReturnType<typeof setTimeout> | null = null;

    function conectar() {
      fuente = new EventSource("/api/realtime/sse", { withCredentials: true });

      fuente.onmessage = (evento) => {
        try {
          const payload = JSON.parse(evento.data) as {
            type?: string;
            data?: { receiptId?: string; esPrueba?: boolean };
          };
          if (payload.type !== COMPROBANTE_POR_AUTORIZAR) return;
          toast.warning(
            payload.data?.esPrueba
              ? "Comprobante de prueba por autorizar"
              : "Comprobante por autorizar",
            {
              id: payload.data?.receiptId,
              description: "El pago no se da por recibido hasta que lo autorices.",
              duration: 15000,
              action: {
                label: "Revisar",
                onClick: () => router.push(rutaDeComprobantes(base)),
              },
            },
          );
          router.refresh();
        } catch {
          /* Un evento mal formado no puede tumbar la escucha del resto. */
        }
      };

      fuente.onerror = () => {
        fuente?.close();
        fuente = null;
        // Sin reconexion, un corte de red deja de avisar en silencio.
        reintento = setTimeout(conectar, 5000);
      };
    }

    conectar();
    return () => {
      fuente?.close();
      if (reintento) clearTimeout(reintento);
    };
  }, [base, router]);

  return null;
}
