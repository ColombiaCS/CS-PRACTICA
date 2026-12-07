"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Unlink } from "lucide-react";
import { toast } from "sonner";
import {
  desvincularTelegramAction,
  desvincularTelegramDeModeloAction,
} from "@/lib/actions/telegram-ubicacion";

/**
 * Desconecta el Telegram de una modelo.
 *
 * Sin `empleadaId` desvincula la cuenta de quien tiene la sesion (ajustes de la
 * modelo); con el, es el admin desde la ficha. Pide confirmacion porque la
 * modelo tendria que repetir la conexion para volver a compartir por Telegram.
 */
export default function DesvincularTelegram({
  empleadaId,
}: {
  empleadaId?: string;
}) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();

  function desvincular() {
    if (
      !window.confirm(
        "¿Desconectar Telegram? Dejará de recibirse su ubicación por ahí.",
      )
    ) {
      return;
    }
    empezar(async () => {
      const resultado = empleadaId
        ? await desvincularTelegramDeModeloAction(empleadaId)
        : await desvincularTelegramAction();
      if (!resultado.ok) {
        toast.error(resultado.error);
        return;
      }
      toast.success("Telegram desconectado.");
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      onClick={desvincular}
      disabled={pendiente}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-700 px-4 text-xs font-bold uppercase tracking-wider text-zinc-300 transition-colors hover:border-[#C5A55A] hover:text-[#C5A55A] disabled:opacity-60"
    >
      <Unlink size={14} aria-hidden="true" />
      {pendiente ? "Desconectando..." : "Desconectar Telegram"}
    </button>
  );
}
