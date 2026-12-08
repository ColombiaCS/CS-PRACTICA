import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import AuthShell from "@/components/cliente/AuthShell";
import RegistroForm from "@/components/cliente/RegistroForm";
import { textoDeRegistro } from "@/lib/acceso-cliente";
import { getCurrentUser } from "@/lib/auth";
import { getModoDeAcceso } from "@/lib/data/modo-de-acceso";
import { destinoSeguroDelCliente } from "@/lib/destino-cliente";
import { codigoDeInvitacion } from "@/lib/referidos";
import { inicioParaRol } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Crear cuenta | Colombia Sexys",
  robots: { index: false },
};

export default async function RegistroPage({
  searchParams,
}: {
  searchParams: Promise<{ siguiente?: string; ref?: string }>;
}) {
  const parametros = await searchParams;
  const destino = destinoSeguroDelCliente(parametros.siguiente);
  const codigoReferido = codigoDeInvitacion(parametros.ref);
  // Un enlace con `ref` que no es un codigo valido se ignoraba sin decir nada:
  // quien lo uso creia estar vinculado a quien lo invito.
  const codigoInvalido = Boolean(parametros.ref?.trim()) && !codigoReferido;
  const usuario = await getCurrentUser();
  if (usuario) {
    redirect(
      (usuario.rol === "cliente" ? destino : null) ?? inicioParaRol(usuario.rol),
    );
  }

  const texto = textoDeRegistro(await getModoDeAcceso());

  return (
    <AuthShell etiqueta={texto.etiqueta} titulo={texto.titulo}>
      {texto.introduccion ? (
        <p className="mb-5 text-center text-sm leading-relaxed text-zinc-400">
          {texto.introduccion}
        </p>
      ) : null}
      {texto.cerrado ? (
        <p className="text-center text-xs text-zinc-500">
          ¿Ya tienes cuenta?{" "}
          <Link
            href="/ingresar"
            className="font-medium text-[#C5A55A] underline-offset-4 hover:underline"
          >
            Inicia sesión
          </Link>
        </p>
      ) : (
        <RegistroForm
          siguiente={destino}
          codigoReferido={codigoReferido}
          codigoInvalido={codigoInvalido}
          textoDelBoton={texto.boton}
          textoPendiente={texto.botonPendiente}
        />
      )}
    </AuthShell>
  );
}
