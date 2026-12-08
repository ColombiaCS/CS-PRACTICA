import { textoDeAcceso, type EstadoDeAcceso } from "@/lib/acceso-cliente";
import TarjetaDePerfil from "./TarjetaDePerfil";

/**
 * Estado del acceso exclusivo para quien aun no lo tiene. Tono sobrio: no
 * promete plazos, no explica criterios y nunca dice "rechazado".
 */
export default function TarjetaDeAcceso({
  acceso,
}: {
  acceso: EstadoDeAcceso | null | undefined;
}) {
  const texto = textoDeAcceso(acceso);

  return (
    <TarjetaDePerfil id="perfil-acceso" titulo="Acceso" destacada>
      <p className="font-heading text-xl font-semibold text-[#E8D5A3]">
        {texto.titulo}
      </p>
      <p className="mt-1 text-sm text-zinc-400">{texto.detalle}</p>
    </TarjetaDePerfil>
  );
}
