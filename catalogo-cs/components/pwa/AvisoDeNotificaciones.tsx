import TarjetaActivarAvisos from "@/components/pwa/TarjetaActivarAvisos";
import { getCurrentUser } from "@/lib/auth";

/**
 * Invitacion a activar las notificaciones, solo para quien tiene sesion.
 *
 * Resuelve la sesion en el servidor (con `getCurrentUser`, deduplicado por
 * peticion) y por eso se monta en los layouts que ya exigen sesion --admin,
 * jefe, empleada, chofer, auditor y el area del cliente--, no en el layout
 * raiz: leer las cookies alli volveria dinamico el catalogo publico, que se
 * sirve estatico. Sin sesion no pinta nada: ni en el login ni en el catalogo.
 */
export default async function AvisoDeNotificaciones({
  conAreaSegura = false,
  className,
}: {
  conAreaSegura?: boolean;
  className?: string;
}) {
  const usuario = await getCurrentUser();
  if (!usuario) return null;
  return (
    <TarjetaActivarAvisos conAreaSegura={conAreaSegura} className={className} />
  );
}
