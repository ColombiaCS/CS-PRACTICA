"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";

/** Cualquier dialogo modal abierto, nativo o hecho a mano con ARIA. */
const SELECTOR_DE_DIALOGO =
  'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]';

/**
 * Avisos flotantes de los paneles y portales.
 *
 * Arriba al centro tapaban la cabecera y el boton de menu a 500 px mientras se
 * veian. Abajo, el aviso queda sobre la barra inferior de jefe y auditor (unos
 * 3.5 rem) y sobre el area segura del movil; en escritorio no hay barra y el
 * margen simplemente lo separa del borde. El boton de cerrar se conserva.
 *
 * Con un dialogo abierto el aviso sube: los botones de accion de un modal viven
 * en su borde inferior y abajo tapaba "Confirmar y Crear Servicio" a 500 px.
 * Los dialogos del proyecto son varios y hechos a mano, asi que en vez de
 * tocar cada uno se observa el DOM y se mueve el aviso donde ninguno tiene
 * botones.
 */
export default function ToasterDelPanel() {
  const hayDialogo = useHayDialogoAbierto();
  const abajo = "calc(4.5rem + env(safe-area-inset-bottom))";
  const arriba = "calc(0.75rem + env(safe-area-inset-top))";
  return (
    <Toaster
      theme="dark"
      position={hayDialogo ? "top-center" : "bottom-center"}
      offset={hayDialogo ? { top: arriba } : { bottom: abajo }}
      mobileOffset={hayDialogo ? { top: arriba } : { bottom: abajo }}
      richColors
      closeButton
    />
  );
}

/** Observa el DOM y avisa si hay un dialogo modal abierto; se agrupa por fotograma. */
function useHayDialogoAbierto() {
  const [hay, setHay] = useState(false);

  useEffect(() => {
    let pendiente = 0;
    const revisar = () => {
      pendiente = 0;
      setHay(document.querySelector(SELECTOR_DE_DIALOGO) !== null);
    };
    const observador = new MutationObserver(() => {
      if (!pendiente) pendiente = requestAnimationFrame(revisar);
    });
    observador.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "role", "aria-modal"],
    });
    revisar();
    return () => {
      observador.disconnect();
      if (pendiente) cancelAnimationFrame(pendiente);
    };
  }, []);

  return hay;
}
