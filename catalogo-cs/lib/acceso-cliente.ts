/*
 * Acceso exclusivo de clientes: tipos y textos del lado del cliente.
 *
 * Es codigo puro para probarlo sin navegador. La barrera real esta en el
 * backend (`JwtAuthGuard` rechaza al cliente sin acceso concedido con un 403);
 * aqui solo se decide que pantalla y que texto ve quien no lo tiene.
 */

export type EstadoDeAcceso = "concedido" | "en_espera" | "rechazado" | "revocado";

/** Respuesta publica de `GET /client-access/modo`. */
export type ModoDeAcceso = {
  modo: "abierto" | "exclusivo";
  /** Si el modo es exclusivo, si se reciben solicitudes sin invitacion. */
  listaDeEspera: boolean;
};

/** Lo que se asume si el backend no contesta: el registro sigue como siempre. */
export const MODO_POR_DEFECTO: ModoDeAcceso = { modo: "abierto", listaDeEspera: true };

/** Pantalla donde el cliente sin acceso ve el estado de su solicitud. */
export const RUTA_CUENTA = "/cuenta";

/**
 * ¿Puede este cliente usar el feed y los chats?
 *
 * `undefined` significa que el backend no mando el dato (una version anterior):
 * se deja pasar, porque encerrar a todos los clientes por un campo ausente
 * seria peor que dejar que el backend, que si decide, responda 403.
 */
export function tieneAccesoDeCliente(
  acceso: EstadoDeAcceso | null | undefined,
): boolean {
  return acceso === undefined || acceso === "concedido";
}

/** Pantallas del cliente que exigen acceso concedido. */
export function exigeAccesoDeCliente(ruta: string): boolean {
  return (
    ruta === "/feed" ||
    ruta === "/chats" ||
    ruta.startsWith("/chats/")
  );
}

/**
 * Texto de la tarjeta de `/cuenta`. `rechazado` y `revocado` comparten texto a
 * proposito, y la palabra "rechazado" no sale nunca: el cliente no necesita
 * saber por que via quedo fuera, y la frase no revela criterios.
 */
export function textoDeAcceso(acceso: EstadoDeAcceso | null | undefined): {
  titulo: string;
  detalle: string;
} {
  if (acceso === "en_espera") {
    return {
      titulo: "Solicitud recibida",
      detalle:
        "Tu cuenta está creada. Revisamos cada solicitud de forma personal y te avisaremos por correo en cuanto tu acceso esté activo.",
    };
  }
  return {
    titulo: "Tu acceso no está activo",
    detalle: "Si crees que se trata de un error, contáctanos.",
  };
}

/** Textos del registro segun el modo. */
export function textoDeRegistro(modo: ModoDeAcceso): {
  etiqueta: string;
  titulo: string;
  introduccion: string | null;
  boton: string;
  botonPendiente: string;
  cerrado: boolean;
} {
  if (modo.modo === "abierto") {
    return {
      etiqueta: "Acceso exclusivo",
      titulo: "Crear cuenta",
      introduccion: null,
      boton: "Crear cuenta",
      botonPendiente: "Creando cuenta",
      cerrado: false,
    };
  }
  return {
    etiqueta: "Acceso por invitación",
    titulo: modo.listaDeEspera ? "Solicitar acceso" : "Acceso por invitación",
    introduccion: modo.listaDeEspera
      ? "Colombia Sexys admite nuevos miembros por invitación o tras revisar su solicitud."
      : "En este momento solo admitimos nuevos miembros por invitación.",
    boton: "Solicitar acceso",
    botonPendiente: "Enviando solicitud",
    cerrado: !modo.listaDeEspera,
  };
}
