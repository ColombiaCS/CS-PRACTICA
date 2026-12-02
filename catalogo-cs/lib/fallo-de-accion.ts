/**
 * Fallo de una Server Action devuelto como valor.
 *
 * En produccion Next oculta el mensaje de una excepcion lanzada por una Server
 * Action y el cliente solo recibe "An error occurred in the Server Components
 * render", en ingles y sin pista de que paso (FIN-05: registrar un efectivo que
 * el backend rechaza con 400). Devolver el mensaje como dato lo conserva en
 * espanol hasta el aviso.
 */
export type FalloDeAccion = { falloDeAccion: string };

export function esFallo(resultado: unknown): resultado is FalloDeAccion {
  return (
    typeof resultado === "object" &&
    resultado !== null &&
    typeof (resultado as FalloDeAccion).falloDeAccion === "string"
  );
}
