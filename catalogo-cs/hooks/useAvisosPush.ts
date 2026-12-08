"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { usePwa } from "@/components/pwa/PwaProvider";
import { pedirConSesion } from "@/lib/client-fetch";
import { capabilitiesFromBrowser, type PwaCapabilities } from "@/lib/pwa";

export type EstadoDeAvisos =
  | "cargando"
  | "sin-soporte"
  | "requiere-instalacion"
  | "sin-activar"
  | "activo"
  | "denegado";

export type DispositivoDeAvisos = {
  id: string;
  userAgent: string | null;
  enabled: boolean;
  lastSeenAt: string;
  lastSentAt: string | null;
  failureCount: number;
};

export type EstadoDelServidor = {
  configured: boolean;
  devices: DispositivoDeAvisos[];
};

function keyToBytes(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/**
 * Todo lo que hace falta para activar los avisos push en este dispositivo.
 *
 * Lo comparten la pagina de ajustes de avisos y la tarjeta que se muestra al
 * entrar: las dos piden el permiso, suscriben al navegador y registran el
 * dispositivo en el backend con el mismo camino, para que ninguna se desvie.
 *
 * Las capacidades del navegador salen del `PwaProvider` y, si este no las
 * calcula (solo lo hace en las rutas del personal), se leen aqui mismo: el
 * area del cliente y la del auditor tambien pueden recibir avisos.
 *
 * `activar` pide el permiso del navegador, asi que solo debe llamarse desde un
 * gesto del usuario.
 */
export function useAvisosPush({
  conEstadoDelServidor = false,
}: { conEstadoDelServidor?: boolean } = {}) {
  const pwa = usePwa();
  const [propias, setPropias] = useState<PwaCapabilities | null>(null);
  const [estado, setEstado] = useState<EstadoDeAvisos>("cargando");
  const [ocupado, setOcupado] = useState(false);
  const [estadoDelServidor, setEstadoDelServidor] =
    useState<EstadoDelServidor | null>(null);

  const delProveedor = pwa?.capabilities ?? null;
  useEffect(() => {
    if (!delProveedor) setPropias(capabilitiesFromBrowser());
  }, [delProveedor]);
  const capabilities = delProveedor ?? propias;

  const refrescar = useCallback(async () => {
    if (!capabilities || !capabilities.pushSupported) {
      setEstado(capabilities ? "sin-soporte" : "cargando");
      return;
    }
    if (capabilities.platform === "ios" && !capabilities.installed) {
      setEstado("requiere-instalacion");
    } else if (Notification.permission === "denied") {
      setEstado("denegado");
    } else {
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        setEstado(subscription ? "activo" : "sin-activar");
        if (subscription) {
          await pedirConSesion("/api/push/suscripciones/vista", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          });
        }
      } catch {
        setEstado("sin-activar");
      }
    }

    if (!conEstadoDelServidor) return;
    try {
      const response = await pedirConSesion("/api/push/estado");
      if (response.ok) {
        setEstadoDelServidor((await response.json()) as EstadoDelServidor);
      }
    } catch {
      // Device actions still work if the summary endpoint is temporarily down.
    }
  }, [capabilities, conEstadoDelServidor]);

  useEffect(() => {
    void refrescar();
  }, [refrescar]);

  /** Pide permiso, suscribe y registra el dispositivo, todo en una llamada. */
  const activar = useCallback(async () => {
    setOcupado(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setEstado(permission === "denied" ? "denegado" : "sin-activar");
        return;
      }

      const keyResponse = await pedirConSesion("/api/push/clave-publica");
      if (keyResponse.status === 401) {
        toast.error("Tu sesión caducó. Vuelve a entrar y reintenta.");
        return;
      }
      if (!keyResponse.ok) throw new Error("No se pudo obtener la clave pública");
      const { clavePublica, activo } = (await keyResponse.json()) as {
        clavePublica: string;
        activo: boolean;
      };
      if (!activo || !clavePublica) {
        toast.error("Los avisos push no están configurados en el servidor.");
        return;
      }

      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyToBytes(clavePublica) as BufferSource,
      });
      const data = subscription.toJSON() as {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      const response = await pedirConSesion("/api/push/suscripciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: data.endpoint,
          keys: { p256dh: data.keys?.p256dh, auth: data.keys?.auth },
        }),
      });
      if (!response.ok) throw new Error("El servidor rechazó la suscripción");
      toast.success("Notificaciones activadas en este dispositivo.");
      await refrescar();
    } catch (error) {
      toast.error("No se pudieron activar las notificaciones.");
      console.error(error);
    } finally {
      setOcupado(false);
    }
  }, [refrescar]);

  const desactivar = useCallback(async () => {
    setOcupado(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const response = await pedirConSesion("/api/push/suscripciones", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        if (!response.ok) throw new Error("No se pudo desactivar en el servidor");
        await subscription.unsubscribe();
      }
      toast.success("Este dispositivo ya no recibirá notificaciones.");
      await refrescar();
    } catch (error) {
      toast.error("No se pudo desactivar. Intenta de nuevo.");
      console.error(error);
    } finally {
      setOcupado(false);
    }
  }, [refrescar]);

  const enviarPrueba = useCallback(async () => {
    setOcupado(true);
    try {
      const response = await pedirConSesion("/api/push/prueba", { method: "POST" });
      if (!response.ok) throw new Error("El servidor rechazó la prueba");
      const { enviados } = (await response.json()) as { enviados: number };
      if (enviados < 1) {
        toast.error("No se encontró ningún dispositivo activo.");
      } else {
        toast.success(
          enviados === 1
            ? "Notificación enviada a tu dispositivo."
            : `Notificación enviada a tus ${enviados} dispositivos.`,
        );
      }
    } catch (error) {
      toast.error("No se pudo enviar la notificación de prueba.");
      console.error(error);
    } finally {
      setOcupado(false);
    }
  }, []);

  return {
    estado,
    ocupado,
    capabilities,
    estadoDelServidor,
    activar,
    desactivar,
    enviarPrueba,
  };
}
