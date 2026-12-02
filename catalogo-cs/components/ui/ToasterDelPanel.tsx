"use client";

import { Toaster } from "sonner";

/**
 * Avisos flotantes de los paneles y portales.
 *
 * Arriba al centro tapaban la cabecera y el boton de menu a 500 px mientras se
 * veian. Abajo, el aviso queda sobre la barra inferior de jefe y auditor (unos
 * 3.5 rem) y sobre el area segura del movil; en escritorio no hay barra y el
 * margen simplemente lo separa del borde. El boton de cerrar se conserva.
 */
export default function ToasterDelPanel() {
  const margen = "calc(4.5rem + env(safe-area-inset-bottom))";
  return (
    <Toaster
      theme="dark"
      position="bottom-center"
      offset={{ bottom: margen }}
      mobileOffset={{ bottom: margen }}
      richColors
      closeButton
    />
  );
}
