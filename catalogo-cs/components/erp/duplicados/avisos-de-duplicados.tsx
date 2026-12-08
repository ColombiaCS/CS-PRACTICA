"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

import {
  DUPLICADO_DETECTADO,
  DUPLICADO_RESUELTO,
  rutaDelDuplicado,
  type BaseDelPanel,
} from "@/lib/duplicados";

/**
 * Levanta el aviso en cuanto el backend detecta un comprobante duplicado y
 * refresca la pantalla para que el bloque de pendientes cuente el nuevo.
 *
 * No pinta nada: se monta en el layout del panel. El aviso no repite datos del
 * cliente; el detalle se lee en la pantalla de accion.
 */
export default function AvisosDeDuplicados({ base }: { base: BaseDelPanel }) {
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
            data?: { incidentId?: string };
          };
          if (payload.type === DUPLICADO_RESUELTO) {
            router.refresh();
            return;
          }
          if (payload.type !== DUPLICADO_DETECTADO) return;
          const id = payload.data?.incidentId;
          toast.warning("Comprobante duplicado por revisar", {
            description: "Quedó retenido; el cliente no recibió ningún aviso.",
            duration: 15000,
            action: {
              label: "Revisar",
              onClick: () => router.push(rutaDelDuplicado(base, id)),
            },
          });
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
